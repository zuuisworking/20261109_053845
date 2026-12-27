#!/usr/bin/env bash
#
# Verifies that the Google Form tokens resolved from the deployment host's
# effective environment files are exactly the canonical values that were
# validated by the release workflow.
#
# The workflow supplies SHA-256 digests, never the token values themselves.
# This script reads the host .env/.release.env files, resolves either the
# inline value or the file-backed secret, and compares a digest in constant
# time-equivalent form without printing either the token or its digest.
#
# Usage:
#   scripts/verify-google-form-token-binding.sh \
#     --env-file <file> [--env-file <file> ...] \
#     --secrets-dir <directory> \
#     --expected-list-sha256 <64 hex> \
#     [--expected-relay-sha256 <64 hex>]
#
# The file-backed secret contract is intentionally narrow:
#   GOOGLE_FORM_LIST_TOKEN_FILE=/run/secrets/<file-name>
#   GOOGLE_FORM_IMAGE_RELAY_TOKEN_FILE=/run/secrets/<file-name>
#
# The corresponding host files are read from --secrets-dir. Later --env-file
# arguments override earlier ones, matching Docker Compose precedence.

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=scripts/lib/release-common.sh
source "${SCRIPT_DIR}/lib/release-common.sh"

ENV_FILES=()
SECRETS_DIR="./secrets"
EXPECTED_LIST_SHA256=""
EXPECTED_RELAY_SHA256=""

while [[ $# -gt 0 ]]; do
  case "$1" in
    --env-file)
      ENV_FILES+=("${2:?--env-file requires a path}")
      shift 2
      ;;
    --secrets-dir)
      SECRETS_DIR="${2:?--secrets-dir requires a directory}"
      shift 2
      ;;
    --expected-list-sha256)
      EXPECTED_LIST_SHA256="${2:?--expected-list-sha256 requires a digest}"
      shift 2
      ;;
    --expected-relay-sha256)
      EXPECTED_RELAY_SHA256="${2-}"
      shift 2
      ;;
    -h | --help)
      sed -n '1,32p' "${BASH_SOURCE[0]}"
      exit 0
      ;;
    *)
      log_error "Unknown argument: $1"
      exit 2
      ;;
  esac
done

[[ "${#ENV_FILES[@]}" -gt 0 ]] || die "At least one --env-file is required."
[[ -n "${EXPECTED_LIST_SHA256}" ]] || die "--expected-list-sha256 is required."
[[ "${EXPECTED_LIST_SHA256}" =~ ^[a-f0-9]{64}$ ]] || die "The expected list-token digest must be 64 lowercase hexadecimal characters."
if [[ -n "${EXPECTED_RELAY_SHA256}" && ! "${EXPECTED_RELAY_SHA256}" =~ ^[a-f0-9]{64}$ ]]; then
  die "The expected relay-token digest must be 64 lowercase hexadecimal characters."
fi

require_command sha256sum

READ_ENV_VALUE=""
READ_ENV_FOUND="false"

# Reads the last literal assignment of one key. Docker Compose env files are
# intentionally simple in this deployment, so quoted values are accepted but
# interpolation is not evaluated.
read_env_value() {
  local file="$1"
  local key="$2"
  local line=""
  local raw=""
  local found="false"

  READ_ENV_VALUE=""
  READ_ENV_FOUND="false"
  [[ -f "${file}" ]] || return 0

  while IFS= read -r line || [[ -n "${line}" ]]; do
    line="${line%$'\r'}"
    [[ "${line}" == "${key}="* ]] || continue
    raw="${line#*=}"
    if [[ "${raw}" == \"*\" && "${raw}" == *\" && "${#raw}" -ge 2 ]]; then
      raw="${raw:1:${#raw}-2}"
    elif [[ "${raw}" == \'*\' && "${raw}" == *\' && "${#raw}" -ge 2 ]]; then
      raw="${raw:1:${#raw}-2}"
    fi
    READ_ENV_VALUE="${raw}"
    found="true"
  done < "${file}"

  READ_ENV_FOUND="${found}"
}

EFFECTIVE_INLINE=""
EFFECTIVE_FILE=""
EFFECTIVE_VALUE=""

resolve_effective_value() {
  local inline_key="$1"
  local file_key="$2"
  local file=""
  local found="false"
  local inline_found="false"
  local file_found="false"
  local inline_value=""
  local file_value=""

  EFFECTIVE_INLINE=""
  EFFECTIVE_FILE=""
  EFFECTIVE_VALUE=""

  for file in "${ENV_FILES[@]}"; do
    inline_found="false"
    file_found="false"
    inline_value=""
    file_value=""

    read_env_value "${file}" "${inline_key}"
    if [[ "${READ_ENV_FOUND}" == "true" ]]; then
      inline_found="true"
      inline_value="${READ_ENV_VALUE}"
    fi
    read_env_value "${file}" "${file_key}"
    if [[ "${READ_ENV_FOUND}" == "true" ]]; then
      file_found="true"
      file_value="${READ_ENV_VALUE}"
    fi

    # Compose gives the last env file that mentions either token source
    # precedence. Reset both variants together so a later file-backed value
    # replaces an earlier inline value, and vice versa. If one file mentions
    # both variants, both remain visible and the mutual-exclusion check below
    # fails closed.
    if [[ "${inline_found}" == "true" || "${file_found}" == "true" ]]; then
      found="true"
      EFFECTIVE_INLINE="${inline_value}"
      EFFECTIVE_FILE="${file_value}"
    fi
  done

  [[ "${found}" == "true" ]] || return 0
}

trim_secret() {
  printf '%s' "$1" | sed -e $'s/\r$//' -e 's/^[[:space:]]*//' -e 's/[[:space:]]*$//'
}

resolve_token() {
  local name="$1"
  local inline_key="$2"
  local file_key="$3"
  local host_file=""
  local relative_path=""

  resolve_effective_value "${inline_key}" "${file_key}"

  if [[ -n "${EFFECTIVE_INLINE}" && -n "${EFFECTIVE_FILE}" ]]; then
    die "${inline_key} and ${file_key} cannot both be configured on the deployment host."
  fi

  if [[ -n "${EFFECTIVE_INLINE}" ]]; then
    EFFECTIVE_VALUE="$(trim_secret "${EFFECTIVE_INLINE}")"
    return 0
  fi

  if [[ -z "${EFFECTIVE_FILE}" ]]; then
    EFFECTIVE_VALUE=""
    return 0
  fi

  [[ "${EFFECTIVE_FILE}" =~ ^/run/secrets/([A-Za-z0-9][A-Za-z0-9._-]*)$ ]] || die "${file_key} must use the canonical /run/secrets/<file-name> path."
  relative_path="${BASH_REMATCH[1]}"
  host_file="${SECRETS_DIR%/}/${relative_path}"
  [[ -f "${host_file}" && ! -L "${host_file}" && -r "${host_file}" ]] || die "${file_key} does not resolve to a readable regular file in the host secrets directory."
  EFFECTIVE_VALUE="$(trim_secret "$(cat "${host_file}")")"
}

token_digest() {
  printf '%s' "$1" | sha256sum | awk '{print $1}'
}

digest_matches() {
  local actual="$1"
  local expected="$2"
  [[ "${#actual}" -eq 64 && "${#expected}" -eq 64 ]] || return 1
  local difference=0
  local index=0
  local left_value=0
  local right_value=0
  while [[ "${index}" -lt 64 ]]; do
    local left="${actual:${index}:1}"
    local right="${expected:${index}:1}"
    printf -v left_value '%d' "'${left}"
    printf -v right_value '%d' "'${right}"
    # OR-accumulate the bytewise XOR. Summing signed differences would accept
    # unrelated digests whose character-code sums happen to cancel.
    difference=$((difference | (left_value ^ right_value)))
    index=$((index + 1))
  done
  [[ "${difference}" -eq 0 ]]
}

resolve_token GOOGLE_FORM_LIST_TOKEN GOOGLE_FORM_LIST_TOKEN GOOGLE_FORM_LIST_TOKEN_FILE
LIST_TOKEN_VALUE="${EFFECTIVE_VALUE}"
[[ -n "${LIST_TOKEN_VALUE}" ]] || die "The deployment host does not configure a guest-list token."
[[ "${#LIST_TOKEN_VALUE}" -ge 32 ]] || die "The deployment-host guest-list token must contain at least 32 characters."

resolve_token GOOGLE_FORM_IMAGE_RELAY_TOKEN GOOGLE_FORM_IMAGE_RELAY_TOKEN GOOGLE_FORM_IMAGE_RELAY_TOKEN_FILE
RELAY_TOKEN_VALUE="${EFFECTIVE_VALUE}"
if [[ -n "${RELAY_TOKEN_VALUE}" ]]; then
  [[ "${#RELAY_TOKEN_VALUE}" -ge 32 ]] || die "The deployment-host guest-photo relay token must contain at least 32 characters."
  [[ "${RELAY_TOKEN_VALUE}" != "${LIST_TOKEN_VALUE}" ]] || die "The deployment-host guest-photo relay token must differ from the guest-list token."
fi

LIST_DIGEST="$(token_digest "${LIST_TOKEN_VALUE}")"
digest_matches "${LIST_DIGEST}" "${EXPECTED_LIST_SHA256}" || die "The deployment-host guest-list token does not match the canonical release value."

if [[ -n "${EXPECTED_RELAY_SHA256}" ]]; then
  [[ -n "${RELAY_TOKEN_VALUE}" ]] || die "The canonical release enables the guest-photo relay, but the deployment host does not configure it."
  RELAY_DIGEST="$(token_digest "${RELAY_TOKEN_VALUE}")"
  digest_matches "${RELAY_DIGEST}" "${EXPECTED_RELAY_SHA256}" || die "The deployment-host guest-photo relay token does not match the canonical release value."
elif [[ -n "${RELAY_TOKEN_VALUE}" ]]; then
  die "The canonical release disables the guest-photo relay, but the deployment host configures a relay token."
fi

log_info "The deployment-host Google Form tokens match the canonical release values."

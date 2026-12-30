# Persetujuan image dan bukti — SIGAP ULP Labuhan

> Terjemahan bahasa Indonesia dari [Image approval and evidence — SIGAP ULP Labuhan](../../operations/image-approval.md).

Dokumen ini menjelaskan bagaimana sebuah image menjadi layak untuk
rollout produksi, dan bukti mana yang harus disimpan untuk
image itu.

## 1. Aturan: image disetujui berdasarkan digest, bukan berdasarkan tag

Rollout produksi menggunakan referensi digest yang persis:

```
ghcr.io/<owner>/<repository>/backend@sha256:<64 lowercase hex characters>
ghcr.io/<owner>/<repository>/frontend@sha256:<64 lowercase hex characters>
docker.io/library/mongo@sha256:<64 lowercase hex characters>
docker.io/library/caddy@sha256:<64 lowercase hex characters>
```

Validator menolak apa pun selain itu, termasuk:

| Referensi | Putusan |
|---|---|
| `ghcr.io/acme/sigap/backend@sha256:not-a-digest` | Ditolak — digest-nya bukan 64 karakter heksadesimal |
| `ghcr.io/acme/sigap/backend:latest` | Ditolak — tag yang mutable |
| `ghcr.io/acme/sigap/backend:v1.4.2` | Ditolak — tag yang mutable |
| `ghcr.io/other-owner/sigap/backend@sha256:<64 hex>` | Ditolak — repository-nya bukan yang diharapkan |
| `docker.io/library/mongo@sha256:<64 hex>` | Diterima ketika itu adalah digest MongoDB yang disetujui |

## 2. Dari mana digest berasal

| Image | Sumber digest |
|---|---|
| Backend dan frontend | Output `digest` dari `docker/build-push-action` di workflow deploy, dicatat dalam release manifest |
| MongoDB dan Caddy | Digest yang di-pin dalam repository variable `MONGO_IMAGE` dan `CADDY_IMAGE` |
| Base image backend | `node:22.13.0-bookworm-slim@sha256:f5a0871ab03b035c58bdb3007c3d177b001c2145c18e81817b71624dcf7d8bff` di `backend/Dockerfile` |
| Base image frontend | `node:22.13.0-alpine@sha256:f2dc6eea95f787e25f173ba9904c9d0647ab2506178c7b5b7c5a3d02bc4af145` dan `nginxinc/nginx-unprivileged:1.27-alpine@sha256:65e3e85dbaed8ba248841d9d58a899b6197106c23cb0ff1a132b7bfe0547e4c0` di `frontend/Dockerfile` |

Digest base image di Dockerfiles di-resolve dari manifest registry
resmi. Ketika versi Node.js atau Nginx berubah, digest harus di-resolve
ulang dan ditinjau dalam perubahan yang sama.

## 3. Alur persetujuan

```mermaid
flowchart TD
    Build["CI mem-build image backend dan frontend"] --> Scan["Trivy mem-scan image<br/>HIGH dan CRITICAL memblok"]
    Scan -->|temuan tidak disetujui| Fix["Terblokir: perbaiki temuan atau<br/>daftarkan pengecualian yang terbatas waktu"]
    Scan -->|bersih| SBOM["SBOM CycloneDX dihasilkan"]
    SBOM --> Provenance["Provenance build dicatat"]
    Provenance --> Publish["Workflow deploy mempublikasikan<br/>tag sha-<source_sha>"]
    Publish --> Digests["Digest ditangkap"]
    Digests --> PublishedScan["Trivy mem-scan digest yang dipublikasikan<br/>di registry, bukan build lokal"]
    PublishedScan -->|temuan tidak disetujui| Block["Job publish gagal,<br/>tidak ada persetujuan yang dicatat"]
    PublishedScan -->|bersih| Review["Approver meninjau digest,<br/>SBOM, dan laporan scan"]
    Review -->|disetujui| Manifest["Release manifest mencatat digest<br/>dan approver yang disebut namanya"]
    Manifest --> HostSet["Set image host yang efektif<br/>dibandingkan dengan digest manifest"]
    HostSet -->|berbeda| Refuse["Rollout ditolak"]
    HostSet -->|cocok| Deploy["Host pull berdasarkan digest"]
```

Approver adalah `creator` dari GitHub deployment record yang
`environment`-nya `production` dan `ref`-nya adalah revisi rilis.
Release manifest menyimpan identitas itu dan timestamp-nya, dan
`scripts/validate-release-manifest.js` menolak manifest tanpa persetujuan
untuk role yang wajib (`release-manager` secara default).

**Persetujuan mencakup byte yang dipublikasikan.** Job publish mem-scan
`ghcr.io/<owner>/<repository>/backend@<digest>` dan digest frontend
yang cocok — image persis yang di-pull oleh host — setelah keduanya
di-push dan sebelum persetujuan dicatat. Laporan scan untuk build lokal
tidak diterima sebagai pengganti.

**Persetujuan diperiksa terhadap host.** Setelah file-file rilis
diinstal dan sebelum stack dimulai,
`scripts/verify-host-image-set.sh` membandingkan set image yang
sebenarnya di-resolve Compose di host dengan empat digest yang dicatat oleh
release manifest yang disetujui. File environment host yang masih menyebut
image MongoDB atau Caddy yang lebih lama menghentikan rollout alih-alih
men-deploy image yang tidak pernah disetujui.

Set image yang efektif di-resolve hanya dari file environment host yang
dideklarasikan. Docker Compose memberikan precedence lebih tinggi pada
environment proses daripada nilai `--env-file`, sehingga pemeriksaan itu
menghapus keempat image variable dari environment-nya sendiri sebelum ia
meminta Compose, dan rollout menghapusnya sebelum ia memulai
stack. Image variable yang di-export di shell profile host
karenanya tidak bisa lolos pemeriksaan maupun mengubah apa yang
di-deploy.

**State saat ini (2026-11-27):** repository remote
`zuuisworking/20261109_053845` **tidak memiliki environments**
(`environments` `total_count: 0`) dan **tidak memiliki workflow
terpublikasi**, sehingga tidak ada production deployment record yang ada dan
workflow tidak dapat membaca approver dari sana. Job `publish` karenanya gagal dengan
"No production deployment record with an approver was found", yang
adalah perilaku fail-closed yang disengaja: pipeline tidak dapat
memalsukan persetujuan. Lihat
[Checklist persiapan operator](operator-setup-checklist.md#0-state-terverifikasi-dari-repository-remote).


## 4. Format pengecualian kerentanan

Pengecualian yang disetujui berada di `security/vulnerability-exceptions.json`.
Setiap entri harus membawa:

| Kolom | Arti |
|---|---|
| `id` | Identifier stabil |
| `advisory` | Identifier CVE atau GHSA; gate menolak apa pun selain itu |
| `package` | Paket dan versi yang terpengaruh |
| `severity` | Severity dari advisory |
| `owner` | Orang atau tim yang bertanggung jawab; wajib |
| `expiresAt` | Tanggal ISO; entri yang kedaluwarsa menggagalkan build |
| `riskTreatment` | Bagaimana risiko ditangani selama pengecualian berlaku |
| `rationale` | Mengapa pengecualian dapat dibenarkan |
| `compensatingControls` | Setidaknya satu kontrol konkret |

`scripts/check-security-exceptions.js` memvalidasi registry ini maupun
registry lisensi, dan `scripts/build-trivy-ignorefile.js` mengubah entri
yang disetujui menjadi file ignore Trivy yang digunakan oleh scan
CI. Pengecualian yang tidak ada di registry karenanya **menggagalkan**
scan — gate tidak pernah mengabaikan sebuah temuan secara diam-diam.

## 5. Format pengecualian lisensi

`security/license-exceptions.json` menggunakan disiplin owner/expiry yang
sama. Satu entri terkini yang ada terdokumentasi di
[Runbook rilis produksi](production-release.md#22-gate-licence-adalah-ekuivalen-yang-terbatas-dan-jujur).

## 6. Bukti yang disimpan

Artefak berikut dihasilkan oleh CI dan harus disimpan untuk periode
audit:

| Artefak | Produsen | Retensi |
|---|---|---|
| `trivy-backend-image.json`, `trivy-frontend-image.json` | Job `images` | Artefak CI, 30 hari secara default; salin ke penyimpanan jangka panjang |
| `sbom-backend.cdx.json`, `sbom-frontend.cdx.json` | Job `images` (CycloneDX) | Sama |
| `build-provenance.json` | Job `images` | Sama |
| Atestasi SBOM dan provenance | `docker/build-push-action` (`sbom: true`, `provenance: mode=max`) dilampirkan pada image yang dipublikasikan di GHCR | Di registry, bersama image-nya |
| `trivy-fs.json` (backend), `trivy-frontend.json` | Job `backend` dan `frontend` | Artefak CI |
| `trivy-backend-published.json`, `trivy-frontend-published.json` | Job `publish` — scan terhadap digest yang dipublikasikan | Artefak CI `published-image-scan-<source_sha>` |
| `contract-gate.json`, `license-report.json` | Job `contracts` | Artefak CI |
| `action-pins.json` | Job `action-pins` | Artefak CI `action-pin-evidence` |
| Release bundle dan `SHA256SUMS` | Job `publish` | Artefak CI `release-bundle-<source_sha>` |
| `release-manifest.json` | Job `publish` | Artefak CI dan host deployment |
| Output Gitleaks | Job `secrets` | Log job |

Retensi default artefak CI 30 hari adalah default platform, **bukan**
keputusan retensi kepatuhan. Kebijakan retensi yang lebih panjang harus
dikonfigurasi di pengaturan repository; itu adalah kewajiban eksternal dan
tercantum di
[Checklist persiapan operator](operator-setup-checklist.md).

## 7. Verifikasi digest di host

Sebelum rollout host me-resolve digest yang akan digunakannya:

```bash
docker pull ghcr.io/<owner>/<repository>/backend@sha256:<64 hex>
docker image inspect ghcr.io/<owner>/<repository>/backend@sha256:<64 hex> \
  --format '{{json .RepoDigests}}'
```

Output `RepoDigests` harus berisi tepat referensi dari release
manifest. Workflow deploy menggunakan `docker compose pull` dengan referensi
digest, yang ter-resolve ke pemeriksaan yang sama.

Selain itu, set image **efektif** dari proyek Compose di host
dibandingkan dengan digest yang disetujui sebelum stack dimulai:

```bash
scripts/verify-host-image-set.sh \
  --compose-file <deploy-path>/docker-compose.prod.yml \
  --env-file <deploy-path>/.env \
  --env-file <deploy-path>/.release.env \
  --expected ghcr.io/<owner>/<repository>/backend@sha256:<64 hex> \
  --expected ghcr.io/<owner>/<repository>/frontend@sha256:<64 hex> \
  --expected docker.io/library/mongo@sha256:<64 hex> \
  --expected docker.io/library/caddy@sha256:<64 hex>
```

Script itu meminta Compose untuk set image yang sebenarnya akan
di-deploy oleh host (`docker compose config --images`) dan membandingkannya
sebagai set dengan referensi yang diharapkan. Sebuah perbedaan
menggagalkan pemeriksaan, sehingga `MONGO_IMAGE` atau `CADDY_IMAGE` yang basi
di file environment host tidak dapat men-deploy image yang
tidak pernah divalidasi atau disetujui. File environment host harus
karenanya mendefinisikan keempat image variable dengan digest yang disetujui.

## 8. Blocker eksternal

- Seorang approver yang disebut namanya dan out-of-band untuk digest harus
  ada. Workflow dapat membaca GitHub deployment record, tetapi ia tidak dapat
  memutuskan bahwa sebuah digest dapat diterima.
- Retensi jangka panjang untuk SBOM, provenance, dan laporan scan harus
  diatur di luar workflow.
- Visibilitas paket GHCR, kebijakan retensi untuk tag yang dipublikasikan,
  dan kebijakan pembersihan tag harus dikonfigurasi di pengaturan
  repository.
- Registry pengecualian kerentanan dan lisensi harus ditinjau secara
  terjadwal; build gagal ketika sebuah entri kedaluwarsa, tetapi manusia harus
  memutuskan untuk memperpanjang, mengganti, atau menghapusnya.
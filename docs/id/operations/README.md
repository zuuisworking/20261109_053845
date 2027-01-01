# Dokumentasi Operations — SIGAP ULP Labuhan

> Terjemahan bahasa Indonesia dari [Operations documentation — SIGAP ULP Labuhan](../../operations/README.md).

Direktori ini menjelaskan bagaimana sebuah rilis produksi disiapkan,
disetujui, di-roll out, diverifikasi, dan di-rollback, serta menyatakan secara
terbuka bagian mana yang diimplementasikan di repositori ini dan bagian mana
yang tetap menjadi tanggung jawab operator eksternal.

| Dokumen | Tujuan |
|---|---|
| [Realita deployment](deployment-reality.md) | Topologi dan endpoint yang benar-benar ada saat ini |
| [Runbook rilis produksi](production-release.md) | Gate rilis, pipeline, dan catatan bukti |
| [Persetujuan image](image-approval.md) | Digest pinning, retensi SBOM/provenance, pengecualian scan |
| [Cadangan dan pemulihan](backup-restore.md) | Cadangan/pemulihan MongoDB plus cadangan upload-volume privat yang terpisah, rehearsal, dan gate retensi |
| [Runbook rollback](rollback-runbook.md) | Referensi rollback, pemicu, dan prosedur |
| [Checklist persiapan operator](operator-setup-checklist.md) | Konfigurasi GitHub dan host remote yang tidak dapat dibuat oleh repositori ini |
| [Deployment gratis](free-tier-deployment.md) | Topologi Cloudflare Pages + Render Free + MongoDB Atlas M0 + Google Drive |

## Bukan klaim

Tidak ada satu pun di direktori ini yang menyatakan bahwa environment
GitHub remote, ruleset, branch protection rule, firewall host, sertifikat
TLS, target cadangan, atau credential store telah dikonfigurasi. Itu semua
adalah kewajiban eksternal. Repositori ini hanya berisi pemeriksaan yang
fail closed ketika semuanya tidak ada:

- `scripts/check-github-release-controls.sh` memverifikasi kontrol rilis
  remote dan gagal ketika sebuah kontrol tidak ada atau tidak dapat
  diverifikasi;
- `scripts/validate-production-release.sh` memverifikasi konfigurasi rilis
  dan fail closed pada image mutable, secret placeholder, kesalahan
  identitas, bundle yang tidak lengkap, manifest checksum bundle yang
  hilang, approved release manifest yang hilang, atau checksum yang tidak
  cocok;
- `scripts/verify-host-image-set.sh` membandingkan set image yang di-resolve
  Compose di host dengan digest yang disetujui, dan fail closed ketika ada
  perbedaan;
- `scripts/prepare-release-env.sh` mencatat environment rilis dan
  referensi rollback dengan set empat-image lengkap yang disetujui, dan
  fail closed ketika set image sebelumnya tidak dapat di-resolve;
- `scripts/backup-mongodb.sh` dan `scripts/restore-mongodb.sh` fail closed
  pada ketidakcocokan identitas, integritas, dan rekonsiliasi.

### State remote yang terverifikasi (2026-11-27)

Inspeksi read-only terhadap `zuuisworking/20261109_053845` menemukan
**tidak ada workflow terpublikasi, tidak ada rulesets, tidak ada
environments, dan tidak ada branch protection untuk
`main`**; inventaris variable dan secret **tidak dapat diverifikasi** karena
endpoint daftar itu mengembalikan 403 untuk token yang aktif.
`scripts/check-github-release-controls.sh` fail closed dan melaporkan
kontrol remote sebagai tidak lengkap. Repository remote tidak dimodifikasi.

Bukti lengkap dan konsekuensinya untuk sebuah rollout dicatat di
[Checklist persiapan operator](operator-setup-checklist.md#0-state-terverifikasi-dari-repository-remote).

Jalankan checklist di [Checklist persiapan operator](operator-setup-checklist.md)
sebelum rollout produksi pertama.
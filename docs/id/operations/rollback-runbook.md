# Runbook rollback — SIGAP ULP Labuhan

> Terjemahan bahasa Indonesia dari [Rollback runbook — SIGAP ULP Labuhan](../../operations/rollback-runbook.md).

Runbook ini menjelaskan cara me-rollback sebuah rilis yang gagal setelah
rollout dimulai.

## 1. Apa arti rollback di sini

Rollback dalam deployment ini berarti **menjalankan ulang Compose stack dengan
digest image dari rilis sebelumnya**. Ini tidak berarti me-revert sebuah
commit, karena host deployment tidak pernah meng-checkout revisi Git: ia
menjalankan image berdasarkan digest.

```mermaid
flowchart TD
    Fail["Rollout atau smoke check gagal"] --> Decide{"Apakah kegagalan disebabkan oleh<br/>image aplikasi?"}
    Decide -->|"ya"| Rollback["Rollback ke digest sebelumnya"]
    Decide -->|"tidak (masalah data)"| DataRestore["Ikuti prosedur data<br/>break-glass di runbook cadangan dan pemulihan"]
    Rollback --> Verify["compose up -d --wait"]
    Verify --> Smoke["Smoke check /api/ready"]
    Smoke -->|"lolos"| Record["Catat bukti rollback"]
    Smoke -->|"gagal"| Escalate["Eskalasi; revisi sebelumnya<br/>juga rusak"]
```

**Rollback kode tidak membatalkan perubahan data.** Jika rilis yang gagal
memigrasi atau merusak data, me-rollback image tidak cukup; gunakan
prosedur database break-glass di
[Cadangan dan pemulihan](backup-restore.md).

## 2. Pemicu

Lakukan rollback ketika salah satu berikut benar:

- smoke check `/api/ready` gagal setelah jendela retry;
- TLS smoke check atau smoke check statis gagal;
- kontainer Caddy tidak pernah menjadi healthy;
- kontainer backend restart berulang kali setelah rollout;
- error rate atau latency dari endpoint publik menurun tepat setelah
  rollout dan penurunan itu dapat dibebankan pada revisi baru.

Jangan me-rollback masalah yang sudah ada sebelum rollout
kecuali revisi baru membuatnya secara nyata lebih buruk. Me-rollback rilis
yang sehat hanya menghapus perbaikannya.

## 3. Referensi rollback

Workflow deploy mencatat referensi rollback **sebelum** revisi baru
dimulai:

```
<deploy-path>/rollback/<source_sha-of-the-rollout>.env
```

File itu berisi set empat-image lengkap yang disetujui dari revisi yang
live **sebelum** rollout:

```
BACKEND_IMAGE=ghcr.io/<owner>/<repository>/backend@sha256:<64 hex>
FRONTEND_IMAGE=ghcr.io/<owner>/<repository>/frontend@sha256:<64 hex>
MONGO_IMAGE=docker.io/library/mongo@sha256:<64 hex>
CADDY_IMAGE=docker.io/library/caddy@sha256:<64 hex>
SOURCE_SHA=<40 hex source sha>
```

Referensi MongoDB dan Caddy adalah bagian dari referensi rollback **secara
sengaja**. Rollback yang hanya memulihkan image aplikasi akan meninggalkan
image MongoDB atau Caddy yang baru disetujui di tempatnya, sehingga stack
yang di-rollback bukan stack yang disetujui dan diuji sebelumnya.

Referensi live disimpan di:

```
<deploy-path>/.release.env
```

`scripts/prepare-release-env.sh` menulis kedua file itu di host. Ia me-resolve
set image sebelumnya dari `.release.env` yang live; ketika file itu tidak
lengkap (ia mungkin lebih tua dari aturan ini), ia memulihkan set tersebut
dari release manifest dari revisi yang disebut oleh file live itu, lalu dari
release manifest lain yang paling baru di bawah `<deploy-path>/releases/`.
Ketika host memang pernah menjalankan sebuah rilis tetapi set image
sebelumnya tidak dapat di-resolve, rollout ditolak:
referensi rollback yang tidak lengkap lebih buruk daripada tanpa rollout.

Satu-satunya pengecualian adalah **instalasi awal**: host yang tidak pernah
menjalankan sebuah rilis tidak memiliki apa pun untuk di-rollback. Script
mencatatnya secara eksplisit di
`<deploy-path>/rollback/<source_sha>.no-previous-release`, dan workflow
deploy menerimanya dengan peringatan eksplisit.

Karena itu prosedur rollback-nya adalah: baca referensi rollback yang
tercatat (ia menyimpan `.release.env` sebelumnya), dan jalankan Compose
stack dengan referensi-referensi itu.

### 3.1 Rollback otomatis

Workflow deploy **tidak** me-rollback secara otomatis. Rollback otomatis
akan memutar ulang mode kegagalan yang sama tanpa keputusan manusia.
Workflow gagal, bukti dipertahankan, dan operator mengikuti runbook
ini.

### 3.2 Rollback manual di host

```bash
cd <deploy-path>

# 1. Inspect the recorded references.
cat .release.env
ls -l rollback/

# 2. Restore the previous references.
cp rollback/<previous-sha>.env .release.env

# 3. Confirm that the references are the complete approved four-image set
#    and that they are exact digests, not tags.
scripts/prepare-release-env.sh --verify .release.env
grep -E '^(BACKEND|FRONTEND|MONGO|CADDY)_IMAGE=' .release.env

# 4. Roll the stack back.
#    The four image variables are removed from the ambient environment first:
#    Docker Compose gives the process environment a higher precedence than an
#    --env-file value, so an exported variable would otherwise override the
#    recorded references.
unset BACKEND_IMAGE FRONTEND_IMAGE MONGO_IMAGE CADDY_IMAGE
docker compose --env-file .env --env-file .release.env \
  -f docker-compose.prod.yml pull
docker compose --env-file .env --env-file .release.env \
  -f docker-compose.prod.yml up -d --wait --remove-orphans
docker compose --env-file .env --env-file .release.env \
  -f docker-compose.prod.yml ps

# 5. Confirm that the stack really runs the rolled-back image set.
scripts/verify-host-image-set.sh \
  --compose-file docker-compose.prod.yml \
  --env-file .env \
  --env-file .release.env \
  --expected "$(sed -n 's/^BACKEND_IMAGE=//p' .release.env)" \
  --expected "$(sed -n 's/^FRONTEND_IMAGE=//p' .release.env)" \
  --expected "$(sed -n 's/^MONGO_IMAGE=//p' .release.env)" \
  --expected "$(sed -n 's/^CADDY_IMAGE=//p' .release.env)"

# 6. Smoke check the rolled-back revision.
curl --fail --silent --show-error https://<PUBLIC_HOST>/api/ready
curl --fail --silent --show-error https://<PUBLIC_HOST>/healthz
```

`scripts/prepare-release-env.sh --verify` menolak referensi yang tidak
mendeklarasikan set empat-image lengkap, sehingga file rollback yang tidak
lengkap tidak dapat digunakan secara tidak sengaja.

Jika `rollback/<previous-sha>.env` tidak ada, referensi sebelumnya dapat
dipulihkan dari tag revisi GHCR (`sha-<source_sha>`), tetapi digest-nya
kemudian harus di-resolve ulang dengan `docker pull` dan `docker image inspect`
sebelum digunakan. Tag tidak boleh ditulis ke `.release.env` secara manual,
dan set yang dipulihkan harus berisi keempat image.

## 4. Rollback ke revisi tertentu yang lebih awal

```bash
cd <deploy-path>

cat > .release.env <<'EOF'
BACKEND_IMAGE=ghcr.io/<owner>/<repository>/backend@sha256:<backend digest>
FRONTEND_IMAGE=ghcr.io/<owner>/<repository>/frontend@sha256:<frontend digest>
MONGO_IMAGE=docker.io/library/mongo@sha256:<mongo digest>
CADDY_IMAGE=docker.io/library/caddy@sha256:<caddy digest>
SOURCE_SHA=<40 hex source sha>
EOF

# The set must be complete before the stack is rolled back.
scripts/prepare-release-env.sh --verify .release.env

# The ambient image variables are removed for the same reason as in the
# automatic rollback procedure above.
unset BACKEND_IMAGE FRONTEND_IMAGE MONGO_IMAGE CADDY_IMAGE
docker compose --env-file .env --env-file .release.env \
  -f docker-compose.prod.yml pull
docker compose --env-file .env --env-file .release.env \
  -f docker-compose.prod.yml up -d --wait --remove-orphans
```

Referensi MongoDB dan Caddy **tidak** dibiarkan pada nilai saat ini:
stack yang di-rollback menjalankan empat image yang sama dengan yang
digunakan revisi sebelumnya saat disetujui.

## 5. Yang **tidak** di-rollback secara otomatis

| Artefak | Perilaku saat rollback |
|---|---|
| Volume MongoDB | Tidak pernah disentuh oleh rollback image. Rollback data adalah operasi break-glass yang terpisah. |
| Volume `uploads_data` | Tidak pernah disentuh oleh rollback image aplikasi. Pemulihan byte image adalah operasi break-glass terpisah dan membutuhkan bukti cadangan/rehearsal upload-volume yang disetujui secara independen. |
| Sertifikat TLS Caddy dan akun ACME | Dipertahankan di volume `caddy_data`. |
| Volume `caddy_config` | Dipertahankan. |
| Credential root bootstrap | Tidak dicabut oleh rollback; lihat `deploy/mongo/README.md`. |
| Release bundle di host | Dipertahankan di bawah `releases/<source_sha>/`; ia adalah bukti apa yang di-deploy. |
| Image GHCR yang dipublikasikan | Dipertahankan; tag-nya terbatas per revisi, sehingga revisi lama tetap dapat di-pull. |

## 6. Setelah rollback

1. Catat insiden: revisi yang gagal, revisi yang
   dipulihkan, timestamp, dan output smoke check.
2. Simpan bundle dan manifest dari revisi yang gagal sebagai bukti; jangan
   hapus.
3. Buka issue yang mendeskripsikan kegagalan dan menautkan artefak CI.
4. Jangan mencoba ulang revisi yang sama sampai penyebabnya dipahami.
5. Jika rollback disebabkan oleh masalah data, ikuti prosedur break-glass
   di [Cadangan dan pemulihan](backup-restore.md) dan pertahankan
   audit trail pemulihan produksi.

## 7. Blocker eksternal

- Rollback yang bergantung pada tag GHCR yang lebih lama mengandaikan tag itu
  tidak dihapus. Kebijakan retensi dan pembersihan tag adalah pengaturan
  repository eksternal.
- Memulihkan database selama insiden mengandaikan cadangan off-host
  ada dan dapat dibaca. Target cadangan itu adalah kewajiban eksternal; lihat
  [Cadangan dan pemulihan](backup-restore.md#3-kewajiban-eksternal-yang-tidak-diimplementasikan).
- Memulihkan byte avatar, trafo, atau image tamu privat selama
  insiden mengandaikan cadangan `uploads_data` off-host terenkripsi yang
  terpisah dan rehearsal pemulihan yang disetujui. Bukti cadangan MongoDB
  tidak mencakup volume itu; lihat
  [Cadangan dan pemulihan](backup-restore.md#16-byte-image-yang-diunggah-berada-di-luar-cadangan-mongodb-ini).
- Catatan insiden, jadwal on-call, dan kanal komunikasi adalah
  kewajiban organisasional dan tidak dikonfigurasi oleh repositori ini.
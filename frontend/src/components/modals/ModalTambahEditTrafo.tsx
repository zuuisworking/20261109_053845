import React, { useState, useEffect, useRef } from 'react'
import { Transformer } from '../../types'
import { api } from '../../services/api'
import { useModalAccessibility } from '../../hooks/useModalAccessibility';
import { ModalErrorAlert } from '../ModalErrorAlert';
import { ModalOverlay } from '../ModalOverlay';

/**
 * Dialog `Tambah Data Trafo` / `Edit Data Trafo`.
 *
 * Struktur, urutan field, dan gaya dialog mengikuti ground truth
 * `.temp/sigap/SIGAP ULP LABUHAN.html` (`#modal-tambah-trafo` dan
 * `#modal-edit-trafo`):
 *
 *   1. Header : ikon + judul, tombol tutup `×`.
 *   2. Form   : Nama / Label Trafo, Kode Penyulang, lalu dua kolom
 *               (Titik Koordinat (Lat, Long) dan Kapasitas).
 *   3. Footer : `Batal` dan tombol simpan.
 *
 * Field `Merek` dan `Pentanahan` tidak ada di ground truth, tetapi nilainya
 * tetap dipertahankan saat proses edit agar data lama tidak hilang (merek
 * dan pentanahan tetap dikelola pada dialog pengukuran beban).
 */
interface Props {
  mode: 'tambah' | 'edit'
  trafo?: Transformer | null
  onClose: () => void
  onSaved: (result?: { photoError?: string }) => void
}

const emptyForm = {
  name: '',
  feeder: '',
  capacity: '',
  brand: '',
  grounding: '',
  coordinates: '',
}

const inputClass =
  'w-full px-4 py-2.5 border border-gray-300 rounded-xl text-sm outline-none focus:ring-2 focus:ring-plnBlue'
const labelClass = 'block text-sm font-medium text-gray-700 mb-1'
const MAX_IMAGE_BYTES = 5 * 1024 * 1024
const ALLOWED_IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp'])

export default function ModalTambahEditTrafo({ mode, trafo, onClose, onSaved }: Props) {
  const dialogRef = useRef<HTMLDivElement>(null)
  const [form, setForm] = useState({ ...emptyForm })
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [photoFile, setPhotoFile] = useState<File | null>(null)
  const [photoPreview, setPhotoPreview] = useState<string | null>(null)
  const [removeExistingPhoto, setRemoveExistingPhoto] = useState(false)

  useModalAccessibility(dialogRef, onClose)

  useEffect(() => {
    if (mode === 'edit' && trafo) {
      let coordinates = ''
      if (trafo.location?.coordinates) {
        const [lon, lat] = trafo.location.coordinates
        coordinates = `${lat}, ${lon}`
      }
      setForm({
        name: trafo.name || '',
        feeder: trafo.feeder || '',
        capacity: trafo.capacity ?? (trafo.capacityKva ? String(trafo.capacityKva) : ''),
        brand: trafo.brand || '',
        grounding: trafo.grounding || '',
        coordinates,
      })
    } else {
      setForm({ ...emptyForm })
    }
    setPhotoFile(null)
    setPhotoPreview(null)
    setRemoveExistingPhoto(false)
    setError('')
  }, [mode, trafo])

  useEffect(() => {
    return () => {
      if (photoPreview) URL.revokeObjectURL(photoPreview)
    }
  }, [photoPreview])

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setForm(prev => ({ ...prev, [e.target.name]: e.target.value }))
    setError('')
  }

  const handlePhotoChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0] ?? null
    setError('')

    if (!file) {
      setPhotoFile(null)
      setPhotoPreview(null)
      return
    }
    if (!ALLOWED_IMAGE_TYPES.has(file.type)) {
      e.target.value = ''
      setPhotoFile(null)
      setPhotoPreview(null)
      setError('Format foto harus JPEG, PNG, atau WebP.')
      return
    }
    if (file.size > MAX_IMAGE_BYTES) {
      e.target.value = ''
      setPhotoFile(null)
      setPhotoPreview(null)
      setError('Ukuran foto maksimal 5 MB.')
      return
    }

    setPhotoFile(file)
    setPhotoPreview(URL.createObjectURL(file))
    setRemoveExistingPhoto(false)
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError('')
    if (!form.name.trim()) { setError('Nama trafo wajib diisi.'); return }
    if (!form.capacity.trim()) { setError('Kapasitas wajib diisi.'); return }
    if (!form.coordinates.trim()) { setError('Titik koordinat wajib diisi.'); return }

    let location: { type: 'Point'; coordinates: [number, number] } | null = null;
    const coordinateText = form.coordinates.trim();
    if (coordinateText) {
      const parts = coordinateText.split(/[\s,]+/).filter(Boolean);
      const latitude = Number(parts[0]);
      const longitude = Number(parts[1]);
      if (
        parts.length !== 2 ||
        !Number.isFinite(latitude) ||
        !Number.isFinite(longitude) ||
        latitude < -90 ||
        latitude > 90 ||
        longitude < -180 ||
        longitude > 180
      ) {
        setError('Format koordinat tidak valid. Contoh: 3.65562, 98.675804');
        return;
      }
      location = { type: 'Point', coordinates: [longitude, latitude] };
    }

    setLoading(true)
    try {
      const initialCapacity =
        mode === 'edit' && trafo
          ? trafo.capacity ?? (trafo.capacityKva ? String(trafo.capacityKva) : '')
          : '';
      const capacityChanged = form.capacity.trim() !== initialCapacity.trim();
      const existingLocation = mode === 'edit' ? trafo?.location : undefined;
      const locationUnchanged =
        existingLocation?.coordinates?.[0] === location?.coordinates?.[0] &&
        existingLocation?.coordinates?.[1] === location?.coordinates?.[1];
      const payload = {
        name: form.name.trim(),
        feeder: form.feeder.trim() || null,
        capacity: form.capacity.trim() || null,
        capacityKva:
          mode === 'edit' && !capacityChanged
            ? trafo?.capacityKva ?? null
            : null,
        brand: form.brand.trim() || null,
        grounding: form.grounding.trim() || null,
        location,
        rawCoordinates:
          mode === 'edit' && locationUnchanged
            ? trafo?.rawCoordinates ?? null
            : null,
      }

      let savedTransformerId = trafo?.id ?? null
      if (mode === 'tambah') {
        const response = await api.createTransformer(payload)
        savedTransformerId = response.data?.id ?? null
      } else if (trafo) {
        await api.updateTransformer(trafo.id, payload)
      }

      let photoError: string | undefined
      if (savedTransformerId && photoFile) {
        try {
          await api.uploadTransformerImage(savedTransformerId, photoFile)
        } catch (photoUploadError: unknown) {
          photoError = photoUploadError instanceof Error
            ? photoUploadError.message
            : 'Foto tidak dapat diunggah.'
        }
      } else if (savedTransformerId && removeExistingPhoto && trafo?.hasImage) {
        try {
          await api.deleteTransformerImage(savedTransformerId)
        } catch (photoDeleteError: unknown) {
          photoError = photoDeleteError instanceof Error
            ? photoDeleteError.message
            : 'Foto lama tidak dapat dihapus.'
        }
      }

      onSaved({ photoError })
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Gagal menyimpan data trafo.'
      setError(msg)
    } finally {
      setLoading(false)
    }
  }

  const isEdit = mode === 'edit'
  const title = isEdit ? 'Edit Data Trafo' : 'Tambah Data Trafo'
  const existingPhotoUrl = isEdit && trafo?.hasImage ? trafo.imageUrl : null

  return (
    <ModalOverlay onBackdropClick={onClose}>
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="transformer-form-title"
        tabIndex={-1}
        className="bg-white rounded-2xl shadow-2xl w-full max-w-lg p-6 fade-in border border-gray-100"
        onClick={e => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex justify-between items-center mb-4 border-b pb-3">
          <h3 id="transformer-form-title" className="text-lg font-bold text-gray-800">
            <i
              className={`fa-solid ${isEdit ? 'fa-pen-to-square' : 'fa-plus-circle'} text-plnBlue mr-2`}
              aria-hidden="true"
            ></i>
            {title}
          </h3>
          <button
            type="button"
            aria-label="Tutup form trafo"
            className="text-gray-400 hover:text-gray-600 text-xl font-bold cursor-pointer"
            onClick={onClose}
          >
            &times;
          </button>
        </div>

        {/* Body */}
        <form onSubmit={handleSubmit} className="space-y-4">
          <ModalErrorAlert message={error} />

          <div>
            <label htmlFor="transformer-name" className={labelClass}>
              Nama / Label Trafo
            </label>
            <input
              id="transformer-name"
              type="text"
              name="name"
              className={inputClass}
              placeholder="Contoh: ML.255 KM.2"
              maxLength={200}
              value={form.name}
              onChange={handleChange}
              required
            />
          </div>

          <div>
            <label htmlFor="transformer-feeder" className={labelClass}>
              Kode Penyulang
            </label>
            <input
              id="transformer-feeder"
              type="text"
              name="feeder"
              className={inputClass}
              placeholder="Contoh: KM.2"
              value={form.feeder}
              onChange={handleChange}
              required={isEdit}
            />
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label htmlFor="transformer-coordinates" className={labelClass}>
                Titik Koordinat (Lat, Long)
              </label>
              <input
                id="transformer-coordinates"
                type="text"
                name="coordinates"
                className={inputClass}
                placeholder="3,655620, 98,675804"
                value={form.coordinates}
                onChange={handleChange}
                required
              />
            </div>
            <div>
              <label htmlFor="transformer-capacity" className={labelClass}>
                Kapasitas
              </label>
              <input
                id="transformer-capacity"
                type="text"
                name="capacity"
                className={inputClass}
                placeholder="Contoh: 160 kVA"
                value={form.capacity}
                onChange={handleChange}
                required
              />
            </div>
          </div>

          <div className="rounded-xl border border-gray-200 bg-gray-50 p-3.5">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div>
                <label htmlFor="transformer-photo" className={labelClass}>
                  Foto Trafo (opsional)
                </label>
                <p className="text-xs text-gray-500">
                  Format JPEG, PNG, atau WebP. Maksimal 5 MB.
                </p>
              </div>
              <input
                id="transformer-photo"
                type="file"
                accept="image/jpeg,image/png,image/webp"
                onChange={handlePhotoChange}
                className="block w-full text-xs text-gray-600 file:mr-3 file:rounded-lg file:border-0 file:bg-plnBlue file:px-3 file:py-2 file:text-xs file:font-semibold file:text-white hover:file:bg-plnDark sm:w-auto"
              />
            </div>

            {(photoPreview || existingPhotoUrl) && (
              <div className="mt-3">
                <img
                  src={photoPreview || existingPhotoUrl || undefined}
                  alt={`Pratinjau foto trafo ${form.name || '-'}`}
                  className="h-40 w-full rounded-lg border border-gray-200 bg-white object-contain"
                />
              </div>
            )}

            {isEdit && trafo?.hasImage && (
              <label className="mt-3 flex items-center gap-2 text-xs text-gray-700">
                <input
                  type="checkbox"
                  checked={removeExistingPhoto}
                  disabled={Boolean(photoFile)}
                  onChange={(event) => setRemoveExistingPhoto(event.target.checked)}
                  className="rounded border-gray-300 text-red-600 focus:ring-red-500"
                />
                Hapus foto lama saat perubahan disimpan
              </label>
            )}
          </div>

          <div className="flex justify-end space-x-3 pt-4 border-t">
            <button
              type="button"
              onClick={onClose}
              disabled={loading}
              className="px-4 py-2 text-sm text-gray-600 bg-gray-100 rounded-xl cursor-pointer disabled:opacity-60"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={loading}
              className="px-5 py-2 text-sm font-bold text-white bg-plnBlue rounded-xl shadow cursor-pointer disabled:opacity-60"
            >
              {loading ? 'Menyimpan...' : isEdit ? 'Simpan Perubahan' : 'Simpan Data Trafo'}
            </button>
          </div>
        </form>
      </div>
    </ModalOverlay>
  )
}

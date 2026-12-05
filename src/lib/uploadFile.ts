// Public identifiers, not secrets. Set both in the host's environment to use your own Cloudinary account.
const CLOUD_NAME = import.meta.env.VITE_CLOUDINARY_CLOUD_NAME || 'nw8kqt5k';
const UPLOAD_PRESET = import.meta.env.VITE_CLOUDINARY_UPLOAD_PRESET || 'ml_default';

/**
 * Uploads a file to Cloudinary.
 * Returns the public URL of the uploaded file.
 */
export async function uploadFile(file: File, folder?: string): Promise<string> {
  const MAX_SIZE_MB = 50;
  if (file.size > MAX_SIZE_MB * 1024 * 1024) {
    throw new Error(`File exceeds ${MAX_SIZE_MB} MB limit.`);
  }

  const formData = new FormData();
  formData.append('file', file);
  formData.append('upload_preset', UPLOAD_PRESET);
  if (folder) {
    formData.append('folder', folder);
  }

  const res = await fetch(`https://api.cloudinary.com/v1_1/${CLOUD_NAME}/auto/upload`, {
    method: 'POST',
    body: formData,
  });

  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    const message: string = err.error?.message || '';
    if (/preset/i.test(message)) throw new Error('File uploads are not set up yet. Ask the site admin to enable them.');
    throw new Error(message || 'The file could not be uploaded.');
  }

  const data = await res.json();
  return data.secure_url;
}

/** Deletes a file given its public URL. (No-op for Cloudinary unsigned uploads) */
export async function deleteFile(publicUrl: string): Promise<void> {
  // Unsigned client-side uploads do not allow deletion for security reasons.
  // Best effort: do nothing.
}

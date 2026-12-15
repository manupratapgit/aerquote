/**
 * Largest file the browser may send. Locally 20 MB (the pre-check limit). On Vercel a request body is capped at
 * 4.5 MB by the platform, so the deployment sets NEXT_PUBLIC_UPLOAD_LIMIT_MB=4 and the browser says so up front
 * instead of failing with a platform error.
 */
export const UPLOAD_LIMIT_MB = Number(process.env.NEXT_PUBLIC_UPLOAD_LIMIT_MB) > 0 ? Number(process.env.NEXT_PUBLIC_UPLOAD_LIMIT_MB) : 20;

export function tooLarge(file: File | null | undefined): string | null {
  if (!file || file.size <= UPLOAD_LIMIT_MB * 1024 * 1024) return null;
  return `${file.name} is ${(file.size / 1048576).toFixed(1)} MB; this demo accepts files up to ${UPLOAD_LIMIT_MB} MB. Send a smaller export or a PDF of the price pages.`;
}

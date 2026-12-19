/**
 * Returns the original image URL safely without rewriting Supabase Storage paths
 * to the paid `/render/image/public/` transformation endpoint, which fails on
 * free-tier Supabase projects.
 */
export function optimizeImageUrl(
  src: string | null | undefined,
  _width: number,
  _quality = 82
): string {
  if (!src) return '';
  const trimmed = src.trim();
  return trimmed
    .replace(/(\/src\/assets\/images\/[a-zA-Z0-9_-]+)\.jpg(\?.*)?$/i, '$1.webp$2')
    .replace(/(\/src\/assets\/images\/(?:cutout_[a-z_]+|shoe_[a-z_]+_cutout))\.png(\?.*)?$/i, '$1.webp$2');
}

export function buildImageSrcSet(
  _src: string | null | undefined,
  _widths: number[] = [400, 640, 960, 1280],
  _quality = 82
): string | undefined {
  return undefined;
}

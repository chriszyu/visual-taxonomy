// Store private paths outside reference records so exports and imports stay portable.
const privateImages = new WeakMap();

export function registerPreviews(refs, manifest) {
  const slugs = new Set(manifest.slugs);
  const sample = new Set(manifest.sample);
  for (const ref of refs) {
    if (!slugs.has(ref.slug) || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(ref.slug)) continue;
    privateImages.set(ref, {
      small: "media/" + ref.slug + "-small.webp",
      large: "media/" + ref.slug + "-large.webp",
    });
  }
  return refs.filter(ref => sample.has(ref.slug) && previewUrl(ref));
}

export function previewUrl(ref, size = "large") {
  return privateImages.get(ref)?.[size] || ref.image_url;
}

export function fitImage(iw, ih, w, h) {
  const scale = Math.min(w / iw, h / ih);
  return { w: iw * scale, h: ih * scale };
}

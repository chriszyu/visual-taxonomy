// Store private paths outside reference records so exports and imports stay portable.
const privateImages = new WeakMap();

export function registerPreviews(refs, manifest, keyFor = ref => ref.slug) {
  const slugs = new Set(manifest.slugs);
  for (const ref of refs) {
    const key = keyFor(ref);
    if (!slugs.has(key) || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(key)) continue;
    privateImages.set(ref, {
      small: "media/" + key + "-small.webp",
      large: "media/" + key + "-large.webp",
    });
  }
}

export function withImages(refs, unavailable = new Set()) {
  return refs.filter(ref => {
    const url = previewUrl(ref);
    return url && !unavailable.has(url) && !unavailable.has(previewUrl(ref, "small"));
  });
}

export function previewUrl(ref, size = "large") {
  return privateImages.get(ref)?.[size] || ref.image_url;
}

export function fitImage(iw, ih, w, h) {
  const scale = Math.min(w / iw, h / ih);
  return { w: iw * scale, h: ih * scale };
}

import "server-only";
import sharp, { type Sharp } from "sharp";
import { adminClient } from "@/lib/supabase/admin";
import { mediaUrl } from "@/lib/media";

/**
 * Turns a site image (WebP) into the square JPEG that Instagram and Facebook take, and stores it
 * in the public media bucket under social/. Instagram's API accepts JPEG only.
 *   cover   dish and guide photos: cropped to fill, keeping the most interesting part
 *   contain product pack shots: shown whole on a white card
 */
const SIZE = 1080;
const CARD = 920; // white card behind a pack shot
const PACK = 760; // the pack fits inside this square
const BACKDROP = "#e7e5e2"; // --color-sand-deep

export async function makeSocialImage(sourcePath: string, name: string, contain: boolean): Promise<string> {
  const src = mediaUrl(sourcePath);
  if (!src) throw new Error("No source image");
  const res = await fetch(src, { cache: "no-store", signal: AbortSignal.timeout(30_000) });
  if (!res.ok) throw new Error(`Could not read the image (${res.status})`);
  const input = sharp(Buffer.from(await res.arrayBuffer())).rotate();

  const white = { r: 255, g: 255, b: 255, alpha: 1 };
  let framed: Sharp;
  if (contain) {
    // Pack shots come on white with wide empty margins: cut the margins, then set the pack on a
    // white rounded card over the site's cream, so a narrow tube still fills a designed square.
    const pack = await input.flatten({ background: white }).trim({ threshold: 12 }).resize(PACK, PACK, { fit: "inside" }).toBuffer();
    const inset = (SIZE - CARD) / 2;
    const canvas = Buffer.from(
      `<svg xmlns="http://www.w3.org/2000/svg" width="${SIZE}" height="${SIZE}"><rect width="${SIZE}" height="${SIZE}" fill="${BACKDROP}"/><rect x="${inset}" y="${inset}" width="${CARD}" height="${CARD}" rx="64" fill="#fff"/></svg>`,
    );
    framed = sharp(canvas).composite([{ input: pack, gravity: "centre" }]);
  } else {
    framed = input.flatten({ background: white }).resize(SIZE, SIZE, { fit: "cover", position: sharp.strategy.attention });
  }
  const jpeg = await framed.jpeg({ quality: 88, mozjpeg: true }).toBuffer();

  // A new name every time: the bucket is cached for a year, so a re-made picture must not reuse an address.
  const path = `social/${name}-${Date.now().toString(36)}.jpg`;
  const up = await adminClient().storage.from("media").upload(path, jpeg, { contentType: "image/jpeg", cacheControl: "31536000", upsert: false });
  if (up.error) throw new Error(`upload: ${up.error.message}`);
  return path;
}

import { useState, useEffect, useRef } from "react";
import { Film } from "lucide-react";

const loadedImageUrlCache = new Set();

function normalizePosterSrc(rawSrc) {
  if (!rawSrc || typeof rawSrc !== "string") return "";
  const trimmed = rawSrc.trim();
  if (
    !trimmed ||
    trimmed === "null" ||
    trimmed === "undefined" ||
    trimmed.startsWith("/posters/")
  ) {
    return "";
  }
  const normalized = trimmed.startsWith("//") ? `https:${trimmed}` : trimmed;
  const dupHttpIdx = normalized.lastIndexOf("https://");
  const deduped = dupHttpIdx > 0 ? normalized.slice(dupHttpIdx) : normalized;
  return deduped.replace(/(image\.tmdb\.org\/t\/p\/)(?:t\/p\/)+/i, "$1");
}

/**
 * Reusable poster image component with loading skeleton, lazy loading,
 * base-URL deduping guard, object-cover framing, and neutral branded unavailable fallback.
 */
export default function MoviePoster({
  src = "",
  title = "Movie",
  alt = "",
  className = "aspect-[2/3] w-full",
  eager = false
}) {
  const safeSrc = normalizePosterSrc(src);
  const imgRef = useRef(null);
  const [loaded, setLoaded] = useState(() => Boolean(safeSrc && loadedImageUrlCache.has(safeSrc)));
  const [failed, setFailed] = useState(!safeSrc);

  useEffect(() => {
    setFailed(!safeSrc);
    const alreadyCached = Boolean(safeSrc && loadedImageUrlCache.has(safeSrc));
    setLoaded(alreadyCached);
    const imgEl = imgRef.current;
    if (safeSrc && imgEl && imgEl.complete) {
      if (imgEl.naturalWidth > 0) {
        loadedImageUrlCache.add(safeSrc);
        setLoaded(true);
      } else {
        setFailed(true);
        setLoaded(true);
      }
    }
  }, [safeSrc]);

  const showUnavailable = !safeSrc || failed;

  return (
    <div
      className={`relative overflow-hidden bg-[#F3F0FF] ${className}`}
    >
      {showUnavailable ? (
        <div className="flex h-full w-full flex-col items-center justify-center border border-[#E5E7F2] bg-gradient-to-b from-[#F8F9FF] to-[#F3F0FF] p-3 text-center">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-white text-[#6035E8] shadow-sm ring-1 ring-[#DDD6FE]">
            <Film className="h-5 w-5" aria-hidden="true" />
          </div>
          <span className="mt-2 line-clamp-2 text-[11px] font-bold text-[#171A3B]">
            {title}
          </span>
          <span className="mt-1 rounded-full bg-white px-2 py-0.5 text-[9px] font-semibold uppercase tracking-wide text-[#6B7190] ring-1 ring-[#E5E7F2]">
            Poster Unavailable
          </span>
        </div>
      ) : (
        <>
          {!loaded && (
            <div
              aria-hidden="true"
              className="absolute inset-0 animate-pulse bg-gradient-to-br from-[#F3F0FF] via-[#E5E7F2] to-[#F8F9FF]"
            />
          )}
          <img
            ref={imgRef}
            src={safeSrc}
            alt={alt || `${title} poster`}
            loading={eager ? "eager" : "lazy"}
            decoding="async"
            onLoad={(e) => {
              if (e.currentTarget.naturalWidth === 0) {
                setFailed(true);
              } else {
                loadedImageUrlCache.add(safeSrc);
              }
              setLoaded(true);
            }}
            onError={() => {
              setFailed(true);
              setLoaded(true);
            }}
            className={`h-full w-full object-cover ${
              loaded ? "opacity-100" : "opacity-0 transition-opacity duration-150"
            }`}
          />
        </>
      )}
    </div>
  );
}

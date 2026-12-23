import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { toPng } from "html-to-image";
import { Download, Share2, X } from "lucide-react";
import {
  shareCardProps,
  WrappedShareCard,
  WrappedSlides,
} from "~/components/wrapped/shared-components";
import { api } from "~/utils/api";
import { cn } from "~/lib/utils";

const overlayButton =
  "flex h-9 items-center gap-2 rounded-full bg-white/90 px-4 text-sm font-medium shadow";
// Both close buttons are the same size and in the same place, so the share
// panel's ✕ covers the Wrapped's ✕ exactly.
const closeButton = cn(overlayButton, "w-9 justify-center px-0");

const SHARE_TEXT = "My Hack Western Wrapped! #HackWestern";
const FILENAME = "hack-western-wrapped.png";

const shareOption =
  "flex flex-col items-center gap-1.5 text-xs font-medium text-white disabled:opacity-50";
const shareIcon =
  "flex size-12 items-center justify-center rounded-full bg-white text-black";

/** The share card as an image, with download and social share options. */
const SharePanel = ({
  card,
  onClose,
}: {
  card: Parameters<typeof WrappedShareCard>[0];
  onClose: () => void;
}) => {
  const cardRef = useRef<HTMLDivElement>(null);
  const [image, setImage] = useState<{ url: string; file: File } | null>(null);
  const [failed, setFailed] = useState(false);

  // Made when the panel opens: phones only allow the share sheet right after
  // a tap, so the image must be ready before the tap.
  useEffect(() => {
    const node = cardRef.current;
    if (!node || failed) return;
    (async () => {
      // Wait for the horse and other pictures, or they are missing from it.
      await Promise.all(
        [...node.querySelectorAll("img")].map((img) =>
          img.decode().catch(() => undefined),
        ),
      );
      const url = await toPng(node, { pixelRatio: 3 });
      const blob = await (await fetch(url)).blob();
      setImage({
        url,
        file: new File([blob], FILENAME, { type: "image/png" }),
      });
    })().catch(() => setFailed(true));
  }, [failed]);

  const download = () => {
    if (!image) return;
    const a = document.createElement("a");
    a.href = image.url;
    a.download = FILENAME;
    a.click();
  };
  // The phone's share menu (Instagram, Messages and so on). Most desktop
  // browsers don't have one, so they only get Download.
  const canShareFile =
    typeof navigator !== "undefined" &&
    !!navigator.canShare?.({
      files: [new File([""], FILENAME, { type: "image/png" })],
    });
  const shareFile = () => {
    if (!image) return;
    void navigator
      .share({ files: [image.file], text: SHARE_TEXT })
      .catch(() => undefined);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Share your Wrapped"
      className="fixed inset-0 z-20 flex flex-col items-center justify-center gap-6 overflow-y-auto bg-black/80 p-4"
    >
      <button
        type="button"
        onClick={onClose}
        aria-label="Close share card"
        className={`${closeButton} absolute right-4 top-4`}
      >
        <X className="size-4" />
      </button>
      <div ref={cardRef} className="w-full max-w-[380px]">
        <WrappedShareCard {...card} />
      </div>
      {failed && (
        <button
          type="button"
          onClick={() => setFailed(false)}
          className="text-sm font-medium text-white underline"
        >
          Couldn&apos;t make the image. Try again
        </button>
      )}
      <div className="flex gap-6">
        <button
          type="button"
          onClick={download}
          disabled={!image}
          className={shareOption}
        >
          <span className={shareIcon}>
            <Download className="size-5" aria-hidden="true" />
          </span>
          Download
        </button>
        {canShareFile && (
          <button
            type="button"
            onClick={shareFile}
            disabled={!image}
            className={shareOption}
          >
            <span className={shareIcon}>
              <Share2 className="size-5" aria-hidden="true" />
            </span>
            Share
          </button>
        )}
      </div>
    </div>
  );
};

/** The hacker's Wrapped, full screen over the live Home page. */
const WrappedOverlay = ({ onClose }: { onClose: () => void }) => {
  const query = api.wrapped.mine.useQuery(undefined, { retry: false });
  // The cache isn't split by account, so never show what was there before.
  const isLoading = !query.isFetchedAfterMount;
  const data = isLoading ? undefined : query.data;
  const [sharing, setSharing] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (sharing) setSharing(false);
      else onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [sharing, onClose]);

  // The portal underneath can't be clicked, tabbed to or scrolled while open.
  useEffect(() => {
    const app = document.getElementById("__next");
    if (app) app.inert = true;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      if (app) app.inert = false;
      document.body.style.overflow = overflow;
    };
  }, []);

  // Rendered outside the app so making the app inert doesn't include it.
  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Your Hack Western Wrapped"
      className="fixed inset-0 z-50 overflow-y-auto overscroll-none bg-black/80"
    >
      <div className="fixed right-4 top-4 z-10 flex gap-2">
        {data && (
          <button
            type="button"
            onClick={() => setSharing(true)}
            className={overlayButton}
          >
            <Share2 className="size-4" aria-hidden="true" />
            Share
          </button>
        )}
        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          className={closeButton}
        >
          <X className="size-4" />
        </button>
      </div>

      <div className="mx-auto w-full max-w-[393px]">
        {isLoading ? (
          <p className="py-16 text-center text-white">Loading…</p>
        ) : data ? (
          <WrappedSlides
            data={data}
            view="portal"
            portalHref="/live?wrapped=1"
          />
        ) : (
          <p className="py-16 text-center text-white">
            Couldn&apos;t load your Wrapped. Please try again later.
          </p>
        )}
      </div>

      {sharing && data && (
        <SharePanel
          card={shareCardProps(data)}
          onClose={() => setSharing(false)}
        />
      )}
    </div>,
    document.body,
  );
};

export default WrappedOverlay;

import { Button } from "@/ui/Button";
import { Dialog } from "@/ui/Dialog";
import { useLightbox } from "./Markdown";
import { openExternal } from "./ops";

export function Lightbox() {
  const { src, alt } = useLightbox();
  const close = () => useLightbox.setState({ src: null, alt: "" });
  return (
    <Dialog open={!!src} onClose={close} bare width={1100} className="bg-sunken">
      {src && (
        <figure className="flex flex-col">
          <img
            src={src}
            alt={alt}
            referrerPolicy="no-referrer"
            className="max-h-[74vh] w-full object-contain"
          />
          <figcaption className="chrome flex items-center gap-3 border-t border-line-1 px-4 py-2.5">
            <span className="min-w-0 flex-1 truncate text-sm text-text-2">{alt || "Image"}</span>
            <Button size="sm" tone="quiet" icon="external" onClick={() => openExternal(src)}>
              Open in browser
            </Button>
            <Button size="sm" icon="close" keys="escape" onClick={close}>
              Close
            </Button>
          </figcaption>
        </figure>
      )}
    </Dialog>
  );
}

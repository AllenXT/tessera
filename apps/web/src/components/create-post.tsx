import { useQueryClient } from "@tanstack/react-query";
import { ImagePlus, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router";
import { toast } from "sonner";
import { MAX_CAPTION, MAX_MEDIA_PER_POST } from "@tessera/shared";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { api } from "@/lib/api";
import { keys } from "@/lib/queries";
import { uploadFile, validateFile } from "@/lib/upload";
import { cn } from "@/lib/utils";

type Picked = { file: File; preview: string };

export function CreatePostDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
}) {
  const [picked, setPicked] = useState<Picked[]>([]);
  const [caption, setCaption] = useState("");
  const [progress, setProgress] = useState<number[] | null>(null);
  const [dragging, setDragging] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const qc = useQueryClient();
  const navigate = useNavigate();

  const reset = () => {
    picked.forEach((p) => URL.revokeObjectURL(p.preview));
    setPicked([]);
    setCaption("");
    setProgress(null);
  };
  useEffect(() => () => picked.forEach((p) => URL.revokeObjectURL(p.preview)), [picked]);

  const addFiles = (files: FileList | File[]) => {
    const next: Picked[] = [];
    for (const file of Array.from(files)) {
      const err = validateFile(file);
      if (err) toast.error(err);
      else next.push({ file, preview: URL.createObjectURL(file) });
    }
    setPicked((cur) => {
      const all = [...cur, ...next];
      if (all.length > MAX_MEDIA_PER_POST)
        toast.error(`Up to ${MAX_MEDIA_PER_POST} photos or videos per post`);
      return all.slice(0, MAX_MEDIA_PER_POST);
    });
  };

  const share = async () => {
    setProgress(picked.map(() => 0));
    try {
      // Uploads run in parallel, each straight to object storage.
      const media = await Promise.all(
        picked.map((p, i) =>
          uploadFile(p.file, (f) =>
            setProgress((cur) => cur && cur.map((v, j) => (j === i ? f : v))),
          ),
        ),
      );
      const post = await api.createPost({ caption, mediaIds: media.map((m) => m.id) });
      await qc.invalidateQueries({ queryKey: keys.posts });
      await qc.invalidateQueries({ queryKey: ["profile"] });
      toast.success("Your post has been shared");
      reset();
      onOpenChange(false);
      navigate(`/p/${post.id}`);
    } catch (err) {
      toast.error((err as Error).message);
      setProgress(null);
    }
  };

  const busy = progress !== null;
  const total = progress ? progress.reduce((a, b) => a + b, 0) / progress.length : 0;

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (busy) return;
        if (!o) reset();
        onOpenChange(o);
      }}
      title="Create new post"
      className="w-[min(94vw,46rem)]"
    >
      {picked.length === 0 ? (
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            addFiles(e.dataTransfer.files);
          }}
          className={cn(
            "flex aspect-square max-h-[70vh] w-full flex-col items-center justify-center gap-4",
            dragging && "bg-sky-50 dark:bg-sky-950",
          )}
        >
          <ImagePlus className="h-20 w-20 stroke-1" />
          <p className="text-xl">Drag photos and videos here</p>
          <Button onClick={() => fileInput.current?.click()}>Select from computer</Button>
        </div>
      ) : (
        <div className="flex max-h-[80vh] flex-col md:flex-row">
          <div className="grid flex-1 grid-cols-3 content-start gap-1 overflow-y-auto bg-neutral-50 p-2 dark:bg-neutral-950">
            {picked.map((p, i) => (
              <div key={p.preview} className="relative aspect-square overflow-hidden rounded">
                {p.file.type.startsWith("video/") ? (
                  <video src={p.preview} muted className="h-full w-full object-cover" />
                ) : (
                  <img
                    src={p.preview}
                    alt={`Selected ${i + 1}`}
                    className="h-full w-full object-cover"
                  />
                )}
                {progress && (
                  <div className="absolute inset-x-0 bottom-0 h-1 bg-black/30">
                    <div
                      className="h-full bg-sky-500 transition-all"
                      style={{ width: `${(progress[i] ?? 0) * 100}%` }}
                    />
                  </div>
                )}
                {!busy && (
                  <button
                    aria-label={`Remove item ${i + 1}`}
                    onClick={() => setPicked((cur) => cur.filter((_, j) => j !== i))}
                    className="absolute top-1 right-1 rounded-full bg-black/60 p-0.5 text-white"
                  >
                    <X className="h-4 w-4" />
                  </button>
                )}
                <span className="absolute bottom-1.5 left-1.5 rounded bg-black/60 px-1.5 text-xs text-white">
                  {i + 1}
                </span>
              </div>
            ))}
            {picked.length < MAX_MEDIA_PER_POST && !busy && (
              <button
                onClick={() => fileInput.current?.click()}
                aria-label="Add more"
                className="flex aspect-square items-center justify-center rounded border-2 border-dashed border-neutral-300 text-neutral-400 hover:text-neutral-600 dark:border-neutral-700"
              >
                <ImagePlus className="h-8 w-8" />
              </button>
            )}
          </div>
          <div className="flex flex-col gap-3 p-4 md:w-72">
            <textarea
              value={caption}
              onChange={(e) => setCaption(e.target.value)}
              maxLength={MAX_CAPTION}
              rows={8}
              disabled={busy}
              placeholder="Write a caption… use #tags and @mentions"
              aria-label="Caption"
              className="w-full resize-none bg-transparent text-sm outline-none"
            />
            <p className="text-right text-xs text-neutral-400">
              {caption.length.toLocaleString()}/{MAX_CAPTION.toLocaleString()}
            </p>
            <Button onClick={share} disabled={busy} className="mt-auto">
              {busy ? `Sharing… ${Math.round(total * 100)}%` : "Share"}
            </Button>
          </div>
        </div>
      )}
      <input
        ref={fileInput}
        type="file"
        accept="image/jpeg,image/png,image/webp,image/gif,video/mp4,video/quicktime,video/webm"
        multiple
        hidden
        data-testid="file-input"
        onChange={(e) => {
          if (e.target.files) addFiles(e.target.files);
          e.target.value = "";
        }}
      />
    </Dialog>
  );
}

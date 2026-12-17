import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import { toast } from "sonner";
import { UpdateProfileInput } from "@tessera/shared";
import { Avatar } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { FieldError, Input, Textarea } from "@/components/ui/input";
import { api } from "@/lib/api";
import { keys, useMe } from "@/lib/queries";
import { uploadFile, validateFile } from "@/lib/upload";

/** Waits for the worker to finish an uploaded image (avatars need the thumbnail). */
async function waitUntilReady(id: string) {
  for (let i = 0; i < 60; i++) {
    const m = await api.media(id);
    if (m.status === "ready") return m;
    if (m.status === "failed") throw new Error("Could not process that image");
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error("Processing took too long, try again");
}

export function SettingsPage() {
  const { data: me } = useMe();
  const qc = useQueryClient();
  const fileInput = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const form = useForm<UpdateProfileInput>({
    resolver: zodResolver(UpdateProfileInput),
    values: me ? { displayName: me.displayName, bio: me.bio } : undefined,
  });
  const save = useMutation({
    mutationFn: api.updateMe,
    onSuccess: (updated) => {
      qc.setQueryData(keys.me, updated);
      void qc.invalidateQueries({ queryKey: ["profile"] });
      toast.success("Profile saved");
    },
    onError: (e) => toast.error(e.message),
  });
  const bio = useWatch({ control: form.control, name: "bio" }) ?? "";
  if (!me) return null;

  const changeAvatar = async (file: File) => {
    const err = validateFile(file);
    if (err || !file.type.startsWith("image/")) return toast.error(err ?? "Please choose an image");
    setUploading(true);
    try {
      const m = await uploadFile(file);
      await waitUntilReady(m.id);
      save.mutate({ avatarMediaId: m.id });
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setUploading(false);
    }
  };

  return (
    <div className="mx-auto max-w-xl px-4 py-8">
      <h1 className="mb-8 text-2xl font-bold">Edit profile</h1>
      <div className="mb-8 flex items-center gap-4 rounded-2xl bg-neutral-100 p-4 dark:bg-neutral-900">
        <Avatar src={me.avatarUrl} name={me.username} size={56} />
        <div className="flex-1">
          <p className="font-semibold">{me.username}</p>
          <p className="text-sm text-neutral-500">{me.displayName}</p>
        </div>
        <Button onClick={() => fileInput.current?.click()} disabled={uploading}>
          {uploading ? "Uploading…" : "Change photo"}
        </Button>
        <input
          ref={fileInput}
          type="file"
          accept="image/*"
          hidden
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void changeAvatar(f);
            e.target.value = "";
          }}
        />
      </div>
      <form onSubmit={form.handleSubmit((v) => save.mutate(v))} className="flex flex-col gap-6">
        <label className="block">
          <span className="mb-2 block font-semibold">Name</span>
          <Input {...form.register("displayName")} />
          <FieldError message={form.formState.errors.displayName?.message} />
        </label>
        <label className="block">
          <span className="mb-2 block font-semibold">Bio</span>
          <Textarea rows={3} maxLength={150} {...form.register("bio")} />
          <span className="mt-1 block text-right text-xs text-neutral-500">{bio.length} / 150</span>
        </label>
        <Button type="submit" disabled={save.isPending} className="self-end px-10">
          Submit
        </Button>
      </form>
    </div>
  );
}

import {
  type ClipboardEvent,
  type DragEvent,
  type ReactNode,
  type RefObject,
  useEffect,
  useRef,
  useState,
} from "react";
import { commands, errorMessage } from "@/data/ipc";
import { toast } from "@/data/toasts";
import { Icon } from "@/icons/Icon";
import { Button } from "@/ui/Button";
import { TextArea } from "@/ui/Controls";
import { cn } from "@/ui/cx";
import { IconButton } from "@/ui/IconButton";
import {
  ACCEPT,
  type AttachTarget,
  assetMarkdown,
  fileName,
  insertBlocks,
  isVideo,
  pendingTokens,
  type Refusal,
  readBase64,
  refusalText,
  refuse,
  settle,
  uploadToken,
} from "./attach";

const uploads = new Map<string, Promise<string>>();

async function upload(file: File, target: AttachTarget): Promise<string> {
  const name = fileName(file);
  try {
    const data = await readBase64(file);
    const url = await commands.assetUpload(
      target.host,
      target.fullName,
      target.asAccount ?? null,
      name,
      data,
    );
    return assetMarkdown(name, url);
  } catch (e) {
    toast.error(`Couldn't upload ${name}`, errorMessage(e));
    return "";
  }
}

export interface Attach {
  area: RefObject<HTMLTextAreaElement | null>;
  busy: boolean;
  over: boolean;
  refused: Refusal | null;
  dismiss: () => void;
  pick: () => void;
  finish: () => void;
  input: ReactNode;
  onPaste: (e: ClipboardEvent) => void;
  drop: {
    onDragOver: (e: DragEvent) => void;
    onDragLeave: (e: DragEvent) => void;
    onDrop: (e: DragEvent) => void;
  };
}

const hasFiles = (e: DragEvent) => [...e.dataTransfer.types].includes("Files");

export function useAttach({
  value,
  onChange,
  target,
  onBrowser,
  disabled,
}: {
  value: string;
  onChange: (next: string) => void;
  target: AttachTarget | null;
  onBrowser: () => void;
  disabled?: boolean;
}): Attach {
  const area = useRef<HTMLTextAreaElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const [refused, setRefused] = useState<Refusal | null>(null);
  const latest = useRef(value);
  latest.current = value;
  const change = useRef(onChange);
  change.current = onChange;
  const live = useRef(true);
  const watched = useRef(new Set<string>());

  const write = (next: string) => {
    latest.current = next;
    change.current(next);
  };

  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
      watched.current.clear();
    };
  }, []);

  useEffect(() => {
    for (const token of pendingTokens(value)) {
      if (watched.current.has(token)) continue;
      watched.current.add(token);
      void (uploads.get(token) ?? Promise.resolve("")).then((markdown) => {
        if (live.current && latest.current.includes(token)) write(settle(latest.current, token, markdown));
      });
    }
  }, [value]);

  const add = (files: File[]) => {
    if (!files.length || disabled) return;
    if (!target) {
      toast.error("Pick a repository first");
      return;
    }
    const no = files.map((f) => refuse(f, target)).find(Boolean);
    setRefused(no ?? null);
    const blocks = files
      .filter((f) => !refuse(f, target))
      .map((f) => {
        const name = fileName(f);
        const token = uploadToken(name);
        uploads.set(token, upload(f, target));
        return { token, alone: isVideo(name) };
      });
    if (!blocks.length) return;
    const el = area.current;
    const next = insertBlocks(latest.current, el?.selectionEnd ?? latest.current.length, blocks);
    write(next.text);
    requestAnimationFrame(() => {
      el?.focus();
      el?.setSelectionRange(next.caret, next.caret);
    });
  };

  const pick = () => {
    if (!target) {
      toast.error("Pick a repository first");
      return;
    }
    const probe = refuse({ name: "image.png", type: "image/png", size: 0 }, target);
    if (probe) setRefused(probe);
    else picker.current?.click();
  };

  return {
    area,
    busy: pendingTokens(value).length > 0,
    over,
    refused,
    dismiss: () => setRefused(null),
    pick,
    finish: () => {
      setRefused(null);
      onBrowser();
    },
    input: (
      <input
        ref={picker}
        type="file"
        accept={ACCEPT}
        multiple
        hidden
        tabIndex={-1}
        aria-hidden
        data-attach-input
        onChange={(e) => {
          add([...(e.target.files ?? [])]);
          e.target.value = "";
        }}
      />
    ),
    onPaste: (e) => {
      const files = [...e.clipboardData.files];
      if (!files.length || e.clipboardData.getData("text/plain")) return;
      e.preventDefault();
      add(files);
    },
    drop: {
      onDragOver: (e) => {
        if (!hasFiles(e) || disabled) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = "copy";
        setOver(true);
      },
      onDragLeave: (e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false);
      },
      onDrop: (e) => {
        if (!hasFiles(e)) return;
        e.preventDefault();
        setOver(false);
        add([...e.dataTransfer.files]);
      },
    },
  };
}

export function AttachNote({ attach, copies }: { attach: Attach; copies?: boolean }) {
  if (!attach.refused) return null;
  return (
    <div
      role="note"
      data-attach-note
      className="chrome flex items-start gap-2.5 rounded-sm bg-raised/70 py-2 pr-1.5 pl-3 text-xs text-text-2 shadow-[inset_0_0_0_1px_var(--line-2)]"
    >
      <Icon name="info" size={14} className="mt-[3px] shrink-0 text-text-3" />
      <span className="min-w-0 flex-1 py-0.5">
        {refusalText(attach.refused)} You can add it on GitHub in your browser.
        {copies && " Finish on GitHub copies your text, so you can paste it there."}
      </span>
      <Button size="xs" icon="external" onClick={attach.finish}>
        Finish on GitHub
      </Button>
      <IconButton icon="x" label="Dismiss" size="xs" onClick={attach.dismiss} />
    </div>
  );
}

export function AttachArea({
  value,
  onChange,
  target,
  onBrowser,
  copies,
  attach: given,
  className,
  wrapClassName,
  ...rest
}: {
  value: string;
  onChange: (next: string) => void;
  target: AttachTarget | null;
  onBrowser: () => void;
  copies?: boolean;
  attach?: Attach;
  wrapClassName?: string;
} & Omit<React.TextareaHTMLAttributes<HTMLTextAreaElement>, "value" | "onChange">) {
  const own = useAttach({ value: given ? "" : value, onChange, target, onBrowser });
  const attach = given ?? own;
  return (
    <div className={cn("flex flex-col gap-2", wrapClassName)}>
      <div className="relative" {...attach.drop}>
        <TextArea
          ref={attach.area}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onPaste={attach.onPaste}
          className={cn(
            "pr-10",
            attach.over && "shadow-[inset_0_0_0_1px_var(--signal-line),0_0_0_3px_var(--signal-soft)]",
            className,
          )}
          {...rest}
        />
        <span className="absolute right-1.5 bottom-3 flex">
          <IconButton
            icon="image"
            label="Add images or videos"
            size="xs"
            placement="top"
            onClick={attach.pick}
          />
        </span>
        {attach.input}
      </div>
      <AttachNote attach={attach} copies={copies} />
    </div>
  );
}

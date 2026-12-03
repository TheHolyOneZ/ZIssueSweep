import { queryClient } from "./client";
import type { FullSettings } from "./hooks";
import { commands, errorMessage } from "./ipc";
import { qk } from "./keys";
import { toast } from "./toasts";

export async function saveSettings(patch: Partial<FullSettings>): Promise<boolean> {
  const prev = queryClient.getQueryData<FullSettings>(qk.settings());
  if (!prev) return false;
  const next = { ...prev, ...patch };
  queryClient.setQueryData(qk.settings(), next);
  try {
    const saved = (await commands.settingsSet(next)) as FullSettings;
    queryClient.setQueryData(qk.settings(), saved);
    return true;
  } catch (e) {
    queryClient.setQueryData(qk.settings(), prev);
    toast.error("Couldn't save that setting", errorMessage(e));
    return false;
  }
}

export function currentSettings(): FullSettings | undefined {
  return queryClient.getQueryData<FullSettings>(qk.settings());
}

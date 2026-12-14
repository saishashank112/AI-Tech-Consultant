export const number = (value: number | null | undefined) =>
  value == null ? "—" : value.toLocaleString("en-US");
export const percent = (value: number | null | undefined) =>
  value == null ? "—" : (100 * value).toFixed(1) + "%";
export const label = (value: string) =>
  value.replaceAll("_", " ").replace(/^./, (s) => s.toUpperCase());
export const when = (value: string) =>
  new Date(value).toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
export const href = (value: string) => {
  try {
    const u = new URL(value);
    return u.protocol === "https:" || u.protocol === "http:"
      ? u.href
      : undefined;
  } catch {
    return undefined;
  }
};
export function download(
  name: string,
  content: string,
  type = "text/markdown",
) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
export type LocalMeeting = {
  id: string;
  title: string;
  analyzed?: boolean;
  status?: string;
};
const key = "hq-meeting-references-v1";
export function references(): LocalMeeting[] {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(key) || "[]");
    return Array.isArray(value)
      ? value.filter(
          (v): v is LocalMeeting =>
            !!v &&
            typeof v === "object" &&
            typeof v.id === "string" &&
            typeof v.title === "string",
        )
      : [];
  } catch {
    return [];
  }
}
export function remember(value: LocalMeeting) {
  try {
    localStorage.setItem(
      key,
      JSON.stringify(
        [value, ...references().filter((item) => item.id !== value.id)].slice(
          0,
          50,
        ),
      ),
    );
  } catch {
    /* Storage can be disabled. */
  }
}

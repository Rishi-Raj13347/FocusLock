export function formatDuration(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const secs = s % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
  }
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

export function formatShortTime(unixSeconds: number): string {
  const d = new Date(unixSeconds * 1000);
  return d.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function triggerBadgeLabel(trigger: string): string {
  switch (trigger) {
    case "LEFT_DESK":
      return "Left Desk";
    case "PHONE_DETECTED":
      return "Phone";
    case "LOOKING_AWAY":
      return "Gaze Away";
    case "CAMERA_BLOCKED":
      return "Cam Blocked";
    case "CAMERA_LOST":
      return "Cam Lost";
    case "YOUTUBE_SHORTS":
      return "YT Shorts";
    case "DISTRACTING_SITE":
      return "Blocked Site";
    case "DISTRACTING_APP":
      return "Blocked App";
    default:
      return trigger.replace(/_/g, " ");
  }
}

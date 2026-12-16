import { AudioLines } from "lucide-react";
export function ConversationBanner({ paused }: { paused: boolean }) {
  return (
    <div role="status" className="banner">
      <AudioLines size={18} />
      Conversation Detected — {paused ? "ANC Paused" : "Volume Reduced"}
    </div>
  );
}

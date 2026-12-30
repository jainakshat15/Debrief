"use client";

import { useSyncExternalStore } from "react";
import { MessageCircle } from "lucide-react";
import { whatsAppHref, whatsAppMessage } from "@/lib/whatsapp";
import { Button, type ButtonProps } from "./button";

export interface WhatsAppButtonProps extends Pick<ButtonProps, "variant" | "size"> {
  /** First line of the message, in bold. */
  title: string;
  /** What the students need to know; long text is shortened. */
  note?: string | null;
  /** The students' page, e.g. "/learn/quizzes/<id>". */
  path: string;
}

/** Opens WhatsApp with a message and a link typed in. Show it only when students can already open that page. */
export function WhatsAppButton({ title, note, path, variant, size }: WhatsAppButtonProps) {
  const origin = useSyncExternalStore(
    () => () => {},
    () => window.location.origin,
    () => "",
  );
  const icon = <MessageCircle aria-hidden />;
  // Until the page is live we don't know the full address, and a link without it would be useless to students.
  if (!origin) {
    return (
      <Button variant={variant} size={size} iconLeft={icon} disabled>
        Share on WhatsApp
      </Button>
    );
  }
  return (
    <Button asChild variant={variant} size={size} iconLeft={icon}>
      <a href={whatsAppHref(whatsAppMessage(title, note, `${origin}${path}`))} target="_blank" rel="noopener noreferrer">
        Share on WhatsApp
      </a>
    </Button>
  );
}

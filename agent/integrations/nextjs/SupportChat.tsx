"use client";
import { usePathname, useRouter } from "next/navigation";
import Script from "next/script";
import { useEffect } from "react";

/** The support chat. Add <SupportChat /> once, in app/layout.tsx. Without an address it shows nothing. */
export function SupportChat() {
  const agent = process.env.NEXT_PUBLIC_SUPPORT_AGENT_URL;
  const router = useRouter();
  const pathname = usePathname();
  useEffect(() => {
    // Links in the chat open like every other link on the site: without reloading, so the chat stays where it is.
    const open = (e: Event) => {
      const { url } = (e as CustomEvent<{ url: string }>).detail;
      // With "basePath" in next.config, the router adds that part itself. It is what the address bar has and usePathname leaves out.
      const shown = location.pathname.replace(/\/$/, ""), page = (pathname ?? "").replace(/\/$/, "");
      const base = shown.endsWith(page) ? shown.slice(0, shown.length - page.length) : "";
      if (base && url !== base && !/^[/?#]/.test(url.startsWith(base) ? url.slice(base.length) : "x")) return; // outside this app: an ordinary link
      e.preventDefault();
      const inside = url.slice(base.length);
      router.push(inside.startsWith("/") ? inside : `/${inside}`);
    };
    addEventListener("support-agent:navigate", open);
    return () => removeEventListener("support-agent:navigate", open);
  }, [router, pathname]);
  return agent ? <Script src={`${agent.replace(/\/$/, "")}/widget.js`} strategy="afterInteractive" /> : null;
}

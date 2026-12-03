import type { Metadata } from "next";
import { DM_Mono, Inter, Outfit } from "next/font/google";
import { Nav } from "@/components/Nav";
import { Footer } from "@/components/Footer";
import { SaveCelebration } from "@/components/mascot/SaveCelebration";
import "./globals.css";

const inter = Inter({
  variable: "--font-inter",
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  display: "swap",
});

// Headings and large numbers: light, airy weights from the 2026 redesign.
const outfit = Outfit({
  variable: "--font-outfit",
  subsets: ["latin"],
  weight: ["200", "300", "400"],
  display: "swap",
});

// Small uppercase labels ("eyebrows") and data lines.
const dmMono = DM_Mono({
  variable: "--font-dm-mono",
  subsets: ["latin"],
  weight: "400",
  display: "swap",
});

export const metadata: Metadata = {
  title: "RateIt: Reviews that matter to you",
  description:
    "RateIt matches real review experiences to your own priorities, so you can see what fits, what is a trade-off, and who said it.",
  icons: { icon: "/brand/rateit-mark.webp" },
};

export default function RootLayout({ children, modal }: { children: React.ReactNode; modal: React.ReactNode }) {
  return (
    <html lang="en" className={`${inter.variable} ${outfit.variable} ${dmMono.variable} h-full antialiased`}>
      <body className="min-h-full flex flex-col overflow-x-clip">
        <a
          href="#main-content"
          className="sr-only focus:not-sr-only focus:absolute focus:top-2 focus:left-2 focus:bg-[var(--color-ink)] focus:text-[var(--color-bg)] focus:px-3 focus:py-2 focus:rounded-full z-50"
        >
          Skip to main content
        </a>
        <Nav />
        <main id="main-content" className="flex-1 w-full overflow-clip">
          {children}
        </main>
        <Footer />
        {modal}
        <SaveCelebration />
      </body>
    </html>
  );
}

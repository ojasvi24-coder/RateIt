import type { Metadata } from "next";
import { Inter, Fraunces } from "next/font/google";
import { Nav } from "@/components/Nav";
import { Footer } from "@/components/Footer";
import { SampleDataBanner } from "@/components/SampleDataBanner";
import { SaveCelebration } from "@/components/mascot/SaveCelebration";
import "./globals.css";

const inter = Inter({
  variable: "--font-inter",
  subsets: ["latin"],
  display: "swap",
});

const fraunces = Fraunces({
  variable: "--font-fraunces",
  subsets: ["latin"],
  display: "swap",
});

export const metadata: Metadata = {
  title: "RateIt: Reviews that matter to you",
  description:
    "RateIt matches real review experiences to your own priorities, so you can see what fits, what is a trade-off, and who said it.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${inter.variable} ${fraunces.variable} h-full antialiased`}>
      <body className="min-h-full flex flex-col">
        <a
          href="#main-content"
          className="sr-only focus:not-sr-only focus:absolute focus:top-2 focus:left-2 focus:bg-[var(--color-primary-dark)] focus:text-white focus:px-3 focus:py-2 focus:rounded z-50"
        >
          Skip to main content
        </a>
        <SampleDataBanner />
        <Nav />
        <main id="main-content" className="flex-1 w-full">
          {children}
        </main>
        <Footer />
        <SaveCelebration />
      </body>
    </html>
  );
}

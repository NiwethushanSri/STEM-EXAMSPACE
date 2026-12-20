import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { Suspense } from "react";
import { jakarta } from "@/components/home/fonts";
import { DevToolsGuard } from "@/components/DevToolsGuard";
import { Snowfall } from "@/components/Snowfall";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  // Share images and icons are linked by full address on the live site, which link previews need.
  metadataBase: new URL("https://www.stemexamspace.co.uk"),
  title: "Stem Examspace",
  description: "Mock exams, marking and results for STEM subjects",
  // The picture itself comes from opengraph-image.jpg and twitter-image.jpg beside this file.
  openGraph: { siteName: "Stem Examspace", type: "website", locale: "en_GB" },
  twitter: { card: "summary_large_image" },
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={`${geistSans.variable} ${geistMono.variable} ${jakarta.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col">
        <DevToolsGuard />
        {/* The snow reads the page address, which pages built ahead of time don't have yet; this lets it load after them. */}
        <Suspense fallback={null}>
          <Snowfall />
        </Suspense>
        {children}
      </body>
    </html>
  );
}

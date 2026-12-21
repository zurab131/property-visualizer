import {
  Cormorant_Garamond,
  Geist,
  Geist_Mono,
  Inter,
  Noto_Sans_Georgian,
  Noto_Serif_Georgian,
  Onest,
  Unbounded,
} from "next/font/google";

/*
 * Latin/Cyrillic faces have no Georgian glyphs, so every stack falls back to a
 * Noto Georgian face. Browsers pick glyphs per character, so mixed text works.
 */

export const georgianSans = Noto_Sans_Georgian({
  subsets: ["georgian", "latin"],
  variable: "--font-georgian-sans",
  display: "swap",
});

export const georgianSerif = Noto_Serif_Georgian({
  subsets: ["georgian", "latin"],
  variable: "--font-georgian-serif",
  display: "swap",
});

export const inter = Inter({
  subsets: ["latin", "cyrillic"],
  variable: "--font-inter",
  display: "swap",
});

export const cormorant = Cormorant_Garamond({
  subsets: ["latin", "cyrillic"],
  weight: ["300", "400", "500", "600"],
  variable: "--font-cormorant",
  display: "swap",
});

export const geist = Geist({
  subsets: ["latin", "cyrillic"],
  variable: "--font-geist",
  display: "swap",
});

export const geistMono = Geist_Mono({
  subsets: ["latin", "cyrillic"],
  variable: "--font-geist-mono",
  display: "swap",
});

export const unbounded = Unbounded({
  subsets: ["latin", "cyrillic"],
  variable: "--font-unbounded",
  display: "swap",
});

export const onest = Onest({
  subsets: ["latin", "cyrillic"],
  variable: "--font-onest",
  display: "swap",
});

export const fontVariables = [
  georgianSans.variable,
  georgianSerif.variable,
  inter.variable,
  cormorant.variable,
  geist.variable,
  geistMono.variable,
  unbounded.variable,
  onest.variable,
].join(" ");

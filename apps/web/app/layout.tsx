import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "AI 课程生成平台",
  description: "AI 课程内容生成与管理平台",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="zh-CN" className="h-full antialiased">
      <body className="min-h-full flex flex-col bg-gray-50">{children}</body>
    </html>
  );
}

import type { Metadata } from "next";
import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import "./globals.css";

export const metadata: Metadata = {
  title: "도쿄 23구 맨션 가격 | trizon estate",
  description: "도쿄 23구 중고 맨션의 주택 용도 매매가격 수준과 분기별 추이를 탐색합니다.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="ko" className="dark">
      <body>
        <div className="page-shell">
          <header className="flex min-h-14 items-center justify-between gap-4 border-b border-border lg:min-h-16">
            <span className="text-base font-medium tracking-tight">trizon estate</span>
            <Button asChild variant="ghost" size="sm">
              <a href="#data-notes">자료 설명</a>
            </Button>
          </header>
          {children}
        </div>
      </body>
    </html>
  );
}

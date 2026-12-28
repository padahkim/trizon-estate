export default function Loading() {
  return (
    <main className="py-6 lg:py-8" aria-busy="true">
      <div>
        <h1 className="text-[28px] leading-[1.15] font-[450] tracking-[-0.03em] text-foreground lg:text-[40px]">
          도쿄 23구 맨션 가격
        </h1>
        <p className="mt-2 text-base text-muted-foreground">가격 자료를 불러오는 중입니다</p>
      </div>

      <div className="mt-6 flex items-center gap-3">
        <div className="h-11 w-full max-w-[320px] rounded-xl bg-secondary" aria-hidden="true" />
        <div className="h-11 w-24 rounded-full bg-secondary" aria-hidden="true" />
      </div>

      <div className="mt-4 grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,3fr)_minmax(360px,2fr)] lg:gap-8">
        <div
          className="h-[clamp(320px,50svh,440px)] rounded-[20px] border border-border bg-[#28243A] sm:rounded-3xl md:h-[480px] lg:h-[clamp(480px,64vh,680px)]"
          aria-hidden="true"
        />
        <div className="space-y-4 py-4 lg:py-8" aria-hidden="true">
          <div className="h-7 w-40 rounded-lg bg-secondary" />
          <div className="h-14 w-56 rounded-lg bg-secondary" />
          <div className="h-5 w-64 rounded-lg bg-secondary" />
          <div className="mt-8 h-[240px] rounded-xl bg-secondary md:h-[280px]" />
        </div>
      </div>
    </main>
  );
}

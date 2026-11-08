export default function Page() {
  return (
    <main className="py-8 lg:py-12">
      <h1 className="text-[28px] leading-[1.15] font-[450] tracking-[-0.03em] lg:text-[40px]">
        도쿄 23구 맨션 가격
      </h1>
      <p className="mt-3 text-muted-foreground">중고 맨션 · 주택 용도 거래</p>
      <section id="data-notes" aria-labelledby="data-notes-title" className="mt-12 border-t border-border pt-8" tabIndex={-1}>
        <h2 id="data-notes-title" className="text-lg font-[540] tracking-tight lg:text-xl">자료를 읽는 방법</h2>
        <p className="mt-3 max-w-3xl text-muted-foreground">
          국토교통성 공개 거래 자료를 구·분기별로 집계한 ㎡당 가격 중앙값입니다.
          거래된 주택의 구성이 분기마다 달라 같은 집의 가격 상승률을 뜻하지 않습니다.
        </p>
      </section>
    </main>
  );
}

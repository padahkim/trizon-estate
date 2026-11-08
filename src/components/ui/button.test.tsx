import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import { Button } from "./button";

test("renders an accessible native disabled button and forwards its label", () => {
  const html = renderToStaticMarkup(<Button disabled aria-label="전체 보기">전체 보기</Button>);
  expect(html).toContain("<button");
  expect(html).toContain('disabled=""');
  expect(html).toContain('aria-label="전체 보기"');
  expect(html).toContain("전체 보기</button>");
});

test("asChild composes a single anchor without nesting interactive elements", () => {
  const html = renderToStaticMarkup(<Button asChild variant="outline"><a href="#data-notes">자료 설명</a></Button>);
  expect(html).toContain('<a href="#data-notes"');
  expect(html).not.toContain("<button");
});

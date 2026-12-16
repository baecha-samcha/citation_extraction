"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { JSDOM } = require("jsdom");
const load = (file) => fs.readFileSync(path.join(__dirname, "..", file), "utf8");
const sources = ["extractor.js", "citationFormatter.js", "crossref.js"].map(load);

function page(head = "", body = "", url = "https://www.example.com/a") {
  const { window } = new JSDOM(`<html><head>${head}</head><body>${body}</body></html>`, { url, runScripts: "outside-only" });
  sources.forEach((source) => window.eval(source));
  return window;
}
function cite(head, body, url) {
  const w = page(head, body, url);
  const data = w.APAExtractor.extractPageData();
  return w.CitationFormatter.formatAPA7Plain({ ...data, title: w.CitationFormatter.toSentenceCase(data.title, data.properNouns) });
}
const ld = (o) => `<script type="application/ld+json">${JSON.stringify(o)}</script>`;
const m = (n, c) => `<meta name="${n}" content="${c}">`;
const p = (n, c) => `<meta property="${n}" content="${c}">`;
const U = "https://www.example.com/a";
const w = page();

test("dates keep month and day", () => {
  for (const text of ["2026-12-15T09:30:00+09:00", "2026-12-15", "2026. 12. 15.", "2026.12.15 09:30", "2026년 12월 15일", "입력 2026년 12월 15일 오전", "20261215", "December 15, 2026", "Dec. 15, 2026", "15 Dec 2026", "Tue, 15 Dec 2026 09:30:00 GMT"]) {
    const d = w.APAExtractor.parseDate(text);
    assert.deepEqual([d.year, d.month, d.day], [2026, 12, 15], text);
  }
});
test("partial and impossible dates", () => {
  const get = (t) => { const d = w.APAExtractor.parseDate(t); return d && [d.year, d.month, d.day]; };
  assert.deepEqual(get("2026-12"), [2026, 12, null]);
  assert.deepEqual(get("2026년 3월"), [2026, 3, null]);
  assert.deepEqual(get("2024"), [2024, null, null]);
  assert.deepEqual(get("2026-02-31"), [2026, null, null]);
  assert.equal(get("no date"), null);
});
test("journal article with all authors", () => {
  assert.equal(cite(m("citation_title", "Effects of caffeine on seed germination") + m("citation_author", "Smith, John") + m("citation_author", "Doe, Jane") + m("citation_author", "Kim, Min-su") + m("citation_publication_date", "2024/03/05") + m("citation_journal_title", "Plant Biology") + m("citation_volume", "12") + m("citation_issue", "3") + m("citation_firstpage", "45") + m("citation_lastpage", "58") + m("citation_doi", "10.1234/pb.2024.001")),
    "Smith, J., Doe, J., & Kim, M.-s. (2024). Effects of caffeine on seed germination. *Plant Biology*, *12*(3), 45–58. https://doi.org/10.1234/pb.2024.001".replace("M.-s.", "M.-S."));
});
test("JSON-LD co-authors, ignoring related stories", () => {
  assert.equal(cite(ld([{ "@type": "NewsArticle", headline: "Big news story today", author: [{ name: "Jane Doe" }, { name: "John Smith" }], datePublished: "2026-01-02", publisher: { name: "Example News" } }, { "@type": "NewsArticle", headline: "Related story", author: { name: "Other Person" } }])),
    `Doe, J., & Smith, J. (2026, January 2). *Big news story today*. Example News. ${U}`);
});
test("organization markup is not the title", () => {
  assert.match(cite(ld({ "@type": "Organization", name: "Example Corporation" }) + p("og:title", "How seeds germinate in spring")), /^\*How seeds germinate in spring\*/);
});
test("subtitle stays, site name goes", () => {
  const site = p("og:site_name", "Example News");
  assert.match(cite(p("og:title", "Artificial intelligence - A winter") + site), /\*Artificial intelligence - A winter\*/);
  assert.match(cite("<title>Artificial intelligence - A winter</title>"), /\*Artificial intelligence - A winter\*/);
  assert.match(cite(p("og:title", "Ocean report - Example News") + site), /\*Ocean report\*/);
});
test("group author is kept, visible reporter wins over it", () => {
  assert.equal(cite(p("og:title", "Mental health fact sheet") + p("og:site_name", "World Health Organization") + m("author", "World Health Organization") + p("article:published_time", "2025-06-01")),
    `World Health Organization. (2025, June 1). *Mental health fact sheet*. ${U}`);
  const body = '<article><span class="byline">가나일보 홍길동·김철수 기자 a@b.kr</span><span class="date">2026. 12. 15.</span></article>';
  assert.match(cite(p("og:title", "한국어 기사 제목입니다") + p("og:site_name", "가나일보") + m("author", "가나일보"), body), /^홍길동, & 김철수\. \(2026, December 15\)/);
});
test("placeholder authors are ignored", () => {
  assert.match(cite(p("og:title", "Ocean warming report") + m("author", "admin")), /^\*Ocean/);
});
test("names", () => {
  const f = (n) => w.CitationFormatter.formatAuthors([n]);
  assert.equal(f("Smith, John"), "Smith, J.");
  assert.equal(f("Ludwig van der Berg"), "van der Berg, L.");
  assert.equal(f("J.K. Rowling"), "Rowling, J. K.");
  assert.equal(f("Martin King Jr."), "King, M., Jr.");
  assert.equal(f("홍길동"), "홍길동");
  const many = w.CitationFormatter.formatAuthors(Array.from({ length: 21 }, (_, i) => `A${String.fromCharCode(97 + i)}x, B`));
  assert.match(many, /, \. \. \. Aux, B\.$/);
});
test("title punctuation and case", () => {
  assert.match(cite(p("og:title", "Can machines think?")), /^\*Can machines think\?\* \(n\.d\.\)/);
  const s = w.CitationFormatter.toSentenceCase;
  assert.equal(s("The Future Of Artificial Intelligence In Modern Schools"), "The future of artificial intelligence in modern schools");
  assert.equal(s("Climate Policy: How Korean Schools Use AI"), "Climate policy: How Korean schools use AI");
  assert.equal(s("Why iPhone Prices Keep Rising"), "Why iPhone prices keep rising");
  assert.equal(s("Seoul opens new library in Mapo"), "Seoul opens new library in Mapo");
  assert.match(cite(p("og:title", "Why Lighthill Criticised Robot Research"), "<p>In 1973, Lighthill criticised robot research.</p>"), /\*Why Lighthill criticised robot research\*/);
});
test("DOI handling", () => {
  const n = w.APAExtractor.normalizeDoi;
  assert.equal(n("https://doi.org/10.1234/abc."), "10.1234/abc");
  assert.equal(page("", "", "https://www.tandfonline.com/doi/full/10.1080/123.456").APAExtractor.extractPageData().doi, "10.1080/123.456");
  assert.equal(page("", '<a href="https://doi.org/10.9/x">ref</a>').APAExtractor.extractPageData().doi, "");
});
test("Crossref record", async () => {
  let asked;
  const work = { type: "journal-article", title: ["Ageing <i>consumers</i>"], author: [{ given: "Maria", family: "Curie" }, { name: "Study Group" }], "container-title": ["Ageing and Society"], volume: "42", issue: "8", page: "1879-1898", issued: { "date-parts": [[2022, 8]] }, DOI: "10.1/x" };
  const data = await w.CrossrefClient.lookup("10.1/x", async (u) => { asked = u; return { ok: true, status: 200, json: async () => ({ message: work }) }; });
  assert.equal(asked, "https://api.crossref.org/works/10.1%2Fx");
  assert.equal(w.CitationFormatter.formatAPA7Plain(data), "Curie, M., & Study Group. (2022). Ageing consumers. *Ageing and Society*, *42*(8), 1879–1898. https://doi.org/10.1/x");
  await assert.rejects(w.CrossrefClient.lookup("10.1/x", async () => ({ ok: false, status: 404 })), /not registered/);
});
test("HTML output is escaped", () => {
  assert.ok(!w.CitationFormatter.formatAPA7HTML({ title: "<img src=x>", journal: "<b>J</b>", volume: "<u>", pages: "<s>", doi: "<a>" }).match(/<(?!\/?i>)/));
});

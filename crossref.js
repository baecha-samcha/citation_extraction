(function (root) {
  "use strict";

  const stripTags = (value) => String(value || "").replace(/<[^>]*>/g, "").replace(/&amp;/g, "&").replace(/\s+/g, " ").trim();

  function mapWork(work) {
    const authors = (work.author || []).map((author) => author.family
      ? { name: author.given ? `${author.family}, ${author.given}${author.suffix ? `, ${author.suffix}` : ""}` : author.family, type: author.given ? "person" : "organization" }
      : { name: stripTags(author.name), type: "organization" }).filter((author) => author.name);
    const parts = [work["published-print"], work.issued, work["published-online"]]
      .map((item) => item?.["date-parts"]?.[0]).find((item) => item?.[0]);
    const title = stripTags(work.title?.[0]);
    const subtitle = stripTags(work.subtitle?.[0]);
    return {
      type: work.type || "",
      title: subtitle && !title.toLowerCase().includes(subtitle.toLowerCase()) ? `${title}: ${subtitle}` : title,
      authors,
      date: parts ? { year: parts[0], month: parts[1] || null, day: parts[2] || null } : null,
      journal: work.type === "journal-article" ? stripTags(work["container-title"]?.[0]) : "",
      volume: work.volume || "",
      issue: work.issue || "",
      pages: work.page || (work["article-number"] ? `Article ${work["article-number"]}` : ""),
      doi: work.DOI || ""
    };
  }

  // Sends only the DOI, and only when the user presses the lookup button.
  async function lookup(doi, fetchImpl = fetch) {
    const response = await fetchImpl(`https://api.crossref.org/works/${encodeURIComponent(doi)}`, { credentials: "omit" });
    if (response.status === 404) throw new Error("This DOI is not registered with Crossref.");
    if (!response.ok) throw new Error(`Crossref returned an error (${response.status}).`);
    return mapWork((await response.json()).message || {});
  }

  root.CrossrefClient = { lookup, mapWork };
})(typeof globalThis !== "undefined" ? globalThis : window);

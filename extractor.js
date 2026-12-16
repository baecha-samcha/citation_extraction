(function (root) {
  "use strict";

  const BAD_TITLE = /^(home|login|log in|sign in|menu|search|search results?|untitled|homepage)$/i;
  const ORG_WORDS = /\b(university|institute|institution|ministry|department|agency|association|organization|organisation|foundation|company|corporation|council|committee|government|office|bureau|news|press|team|staff|editorial|media|journal|magazine|newspaper|times|daily|tribune|herald|gazette|chronicle|network|reuters|associated\s+press|bbc|cnn)\b/i;
  const NON_AUTHOR_WORDS = /\b(?:admin|administrator|editor|moderator|contributor|guest|anonymous|unknown|published|updated|posted|copyright|privacy|terms|login|subscribe|newsletter|read\s+more)\b/i;
  const KOREAN_ORG_WORDS = /(?:뉴스|신문|일보|방송|미디어|통신|매거진|저널|대학교|대학|연구소|기관|정부|부처|위원회|협회|재단|회사|법인|팀|스태프|편집부|취재팀|운영진)/;
  const KOREAN_NON_AUTHOR_WORDS = /(?:관리자|운영자|익명|알 수 없음|기자|에디터|편집자|작성자|저자|기고자|구독|로그인|개인정보|약관)/;

  const MONTH_NAMES = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
  const ARTICLE_TYPE = /(?:Article|BlogPosting|Report|Thesis|Book|Chapter)$/;
  const PAGE_TYPE = /(?:WebPage|AboutPage|FAQPage|QAPage|CreativeWork|VideoObject|PodcastEpisode)$/;
  const REPORTER = /([가-힣]{2,4}(?:\s*[·,]\s*[가-힣]{2,4})*)\s*[가-힣]{0,4}기자(?![가-힣])/g;

  function comparable(value) {
    return normalizeWhitespace(value).toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
  }

  function hasType(item, pattern) {
    return [].concat(item["@type"] || []).some((type) => pattern.test(String(type)));
  }

  // The first article-like block describes the page; later ones are usually related stories.
  function primaryItem(jsonLd) {
    return jsonLd.find((item) => hasType(item, ARTICLE_TYPE) && (item.headline || item.name))
      || jsonLd.find((item) => item.headline)
      || jsonLd.find((item) => hasType(item, PAGE_TYPE))
      || null;
  }

  function normalizeWhitespace(value) {
    return String(value || "").replace(/[\u00a0\u2000-\u200b\u2028\u2029]+/g, " ").replace(/\s+/g, " ").trim();
  }

  function getTextSafely(node) {
    if (!node) return "";
    return normalizeWhitespace(node.getAttribute?.("content") || node.textContent || "");
  }

  function meta(selector) {
    return normalizeWhitespace(document.querySelector(selector)?.getAttribute("content") || "");
  }

  function parseJsonLd() {
    const result = [];
    document.querySelectorAll('script[type="application/ld+json"]').forEach((script) => {
      try {
        const parsed = JSON.parse(script.textContent.replace(/^\s*<!--|-->\s*$/g, ""));
        const visit = (item) => {
          if (!item || typeof item !== "object") return;
          if (Array.isArray(item)) return item.forEach(visit);
          if (Array.isArray(item["@graph"])) item["@graph"].forEach(visit);
          if (item["@type"] || item.headline || item.name || item.author || item.datePublished) result.push(item);
        };
        visit(parsed);
      } catch (_) {
        // Invalid JSON-LD blocks are common and are ignored independently.
      }
    });
    return result;
  }

  function domainFallback() {
    const host = location.hostname.replace(/^www\./i, "");
    const main = host.split(".").slice(0, -1).join(".") || host;
    return main.split(/[.-]/).filter(Boolean).map((part) => part.charAt(0).toUpperCase() + part.slice(1)).join(" ");
  }

  function cleanTitle(value, websiteName) {
    let title = normalizeWhitespace(value)
      .replace(/^[\s\-–—|:;·•]+|[\s\-–—|:;·•]+$/g, "")
      .replace(/\s*[\u200e\u200f]\s*/g, "");
    // Only a suffix that really is the site name is removed, so subtitles survive.
    const names = [comparable(websiteName), comparable(domainFallback())].filter(Boolean);
    let match;
    while ((match = title.match(/^(.+)\s(?:\||-|–|—|::|·)\s(.+?)$/)) && names.includes(comparable(match[2]))) {
      title = match[1].trim();
    }
    return title.replace(/[\s|:;\-–—]+$/g, "");
  }

  function scoreTitleCandidate(candidate) {
    const text = normalizeWhitespace(candidate.value);
    let score = Number(candidate.baseScore || 0);
    if (text.length < 5) score -= 80;
    else if (text.length <= 160) score += 12;
    if (text.length > 220) score -= 45;
    if (BAD_TITLE.test(text) || /\b(cookie|privacy policy|terms of use|navigation)\b/i.test(text)) score -= 90;
    if (candidate.element?.closest("article, main")) score += 18;
    if (candidate.element && candidate.element.getBoundingClientRect) {
      const rect = candidate.element.getBoundingClientRect();
      if (rect.width > 250 && rect.top < Math.max(innerHeight * 1.5, 1200)) score += 8;
    }
    return score;
  }

  function addCandidate(list, value, source, baseScore, element) {
    const clean = normalizeWhitespace(value);
    if (!clean) return;
    if (list.some((item) => item.value.toLowerCase() === clean.toLowerCase())) return;
    list.push({ value: clean, source, baseScore, element });
  }

  function extractWebsiteName(jsonLd) {
    for (const item of jsonLd) {
      const publisher = item.publisher;
      const name = typeof publisher === "string" ? publisher : publisher?.name;
      if (name) return { value: normalizeWhitespace(name), source: "JSON-LD publisher.name" };
    }
    const choices = [
      [meta('meta[property="og:site_name"]'), 'meta[property="og:site_name"]'],
      [meta('meta[name="application-name"]'), 'meta[name="application-name"]']
    ];
    for (const [value, source] of choices) if (value) return { value, source };
    const docTitle = normalizeWhitespace(document.title);
    const match = docTitle.match(/^(.+)\s(\||-|–|—|::|·)\s([^|–—]{2,60})$/);
    if (match) {
      const host = comparable(location.hostname);
      const suffix = comparable(match[3]);
      const headings = [meta('meta[property="og:title"]'), ...Array.from(document.querySelectorAll("h1"), getTextSafely)].map(comparable);
      const isSite = match[2] === "|" || match[2] === "::" || (suffix && host.includes(suffix)) || headings.includes(comparable(match[1]));
      if (!isSite) return { value: domainFallback(), source: "domain fallback" };
    }
    if (match) return { value: normalizeWhitespace(match[3]), source: "document.title separator suffix" };
    return { value: domainFallback(), source: "domain fallback" };
  }

  function extractPublisher(jsonLd, websiteName) {
    for (const item of jsonLd) {
      const publisher = item.publisher;
      const name = typeof publisher === "string" ? publisher : publisher?.name;
      if (name) return { value: normalizeWhitespace(name), source: "JSON-LD publisher.name" };
    }
    const value = meta('meta[name="publisher"]') || meta('meta[name="DC.publisher"]') || meta('meta[name="dcterms.publisher"]');
    return { value: value || websiteName, source: value ? "publisher metadata" : "website name fallback" };
  }

  function extractTitle(jsonLd, websiteName) {
    const candidates = [];
    const primary = primaryItem(jsonLd);
    if (primary?.headline) addCandidate(candidates, primary.headline, "JSON-LD headline", 115);
    else if (primary) addCandidate(candidates, primary.name, "JSON-LD name", hasType(primary, ARTICLE_TYPE) ? 102 : 70);
    [
      ['meta[name="citation_title"]', 110],
      ['meta[property="og:title"]', 92],
      ['meta[name="twitter:title"]', 86],
      ['meta[name="DC.title"], meta[name="dcterms.title"]', 84]
    ].forEach(([selector, score]) => addCandidate(candidates, meta(selector), selector, score));
    document.querySelectorAll("article h1").forEach((el) => addCandidate(candidates, getTextSafely(el), "article h1", 104, el));
    document.querySelectorAll("main h1").forEach((el) => addCandidate(candidates, getTextSafely(el), "main h1", 101, el));
    document.querySelectorAll("h1").forEach((el) => addCandidate(candidates, getTextSafely(el), "h1", 75, el));
    document.querySelectorAll("article h2, main h2").forEach((el) => {
      const text = getTextSafely(el);
      if (text.length >= 8 && text.length <= 180) addCandidate(candidates, text, "article/main h2", 58, el);
    });
    addCandidate(candidates, document.title, "document.title", 35);
    candidates.forEach((candidate) => {
      candidate.value = cleanTitle(candidate.value, websiteName);
      candidate.score = scoreTitleCandidate(candidate);
      delete candidate.element;
      delete candidate.baseScore;
    });
    candidates.sort((a, b) => b.score - a.score);
    const best = candidates.find((candidate) => candidate.value.length >= 5 && !BAD_TITLE.test(candidate.value));
    return { value: best?.value || cleanTitle(document.title, websiteName) || "Untitled page", source: best?.source || "document.title fallback", candidates };
  }

  function cleanAuthor(value) {
    return normalizeWhitespace(value)
      .replace(/^(?:by|written\s+by|posted\s+by)\s+/i, "")
      .replace(/^(?:author(?:s)?|작성자|저자)(?:\s*[:：]\s*|\s+)/i, "")
      .replace(/\s+(?:기자|에디터|편집자|작성자|저자)\s*$/i, "")
      .replace(/\s+(?:\||·)\s+.*$/, "")
      .replace(/\s*,?\s*(?:published|updated|posted)\b.*$/i, "")
      .trim();
  }

  function koreanReporters(value) {
    return Array.from(normalizeWhitespace(value).matchAll(REPORTER))
      .flatMap((match) => match[1].split(/\s*[·,]\s*/))
      .filter((name) => !KOREAN_ORG_WORDS.test(name) && !KOREAN_NON_AUTHOR_WORDS.test(name) && !/[부국]$/.test(name));
  }

  function splitAuthorPieces(value) {
    const reporters = koreanReporters(value);
    if (reporters.length) return reporters;
    const cleaned = cleanAuthor(value);
    if (!cleaned) return [];
    let pieces;
    if (/\s(?:and|&)\s|;/.test(cleaned)) pieces = cleaned.split(/\s*(?:;|\band\b|&)\s*/i);
    else if ((cleaned.match(/,/g) || []).length >= 2 && !ORG_WORDS.test(cleaned)) pieces = cleaned.split(/\s*,\s*/);
    else pieces = [cleaned];
    return pieces.map(cleanAuthor).filter((name) => name.length >= 2 && name.length <= 100);
  }

  function isLikelyPersonName(name) {
    const value = cleanAuthor(name);
    if (!value) return false;
    if (ORG_WORDS.test(value) || NON_AUTHOR_WORDS.test(value)) return false;
    if (KOREAN_ORG_WORDS.test(value) || KOREAN_NON_AUTHOR_WORDS.test(value)) return false;
    if (/https?:|www\.|@|#|copyright|all rights reserved/i.test(value)) return false;
    if (/\d/.test(value)) return false;
    if (!/^[\p{L}\p{M}][\p{L}\p{M}\s.'’,-]*$/u.test(value)) return false;

    const commaParts = value.split(/\s*,\s*/).filter(Boolean);
    const normalized = commaParts.length === 2 ? `${commaParts[1]} ${commaParts[0]}` : value;
    const parts = normalized
      .split(/\s+/)
      .map((part) => part.replace(/^[.'’,\-]+|[.'’,\-]+$/g, ""))
      .filter(Boolean);
    if (!parts.length || parts.length > 5) return false;
    if (/^(?:the|a|an)$/i.test(parts[0])) return false;

    const lettersOnly = normalized.replace(/[^\p{L}\p{M}]/gu, "");
    if (/[\u3131-\uD79D]/.test(normalized)) {
      return lettersOnly.length >= 2 && lettersOnly.length <= 12 && parts.length <= 3;
    }

    if (parts.length < 2) return false;
    return parts.every((part) => /^[\p{L}\p{M}](?:[\p{L}\p{M}.'’-]*|\.)$/u.test(part) && part.length <= 30);
  }

  function isLikelyOrganization(name) {
    const value = normalizeWhitespace(name);
    return value.length >= 2 && value.length <= 100
      && !/https?:|www\.|@|#|copyright|all rights reserved/i.test(value)
      && !NON_AUTHOR_WORDS.test(value) && !KOREAN_NON_AUTHOR_WORDS.test(value)
      && (ORG_WORDS.test(value) || KOREAN_ORG_WORDS.test(value));
  }

  function splitAuthors(value) {
    return splitAuthorPieces(value).filter(isLikelyPersonName);
  }

  function authorType(name) {
    return ORG_WORDS.test(name) || (!/[\u3131-\uD79D]/.test(name) && name.split(/\s+/).length > 5)
      ? "organization" : "person";
  }

  function scoreAuthorCandidate(candidate) {
    const text = cleanAuthor(candidate.value);
    let score = candidate.baseScore;
    if (text.length < 2) score -= 70;
    if (text.length > 120 || text.split(/\s+/).length > 12) score -= 55;
    if (/\b\d{4}\b|\b(?:january|february|march|april|may|june|july|august|september|october|november|december)\b/i.test(text)) score -= 45;
    if (/^https?:|@|copyright|all rights reserved/i.test(text)) score -= 55;
    if (!splitAuthorPieces(text).some(isLikelyPersonName)) score -= 130;
    return score;
  }

  function extractAuthors(jsonLd, websiteName) {
    const candidates = [];
    // tier: which kind of evidence this is. All authors of the winning source are kept.
    const add = (value, source, baseScore, element, organization) => {
      const raw = normalizeWhitespace(value);
      if (!raw || candidates.some((item) => item.source === source && item.raw === raw)) return;
      candidates.push({ raw, value: cleanAuthor(raw), source, baseScore, element, organization });
    };
    const primary = primaryItem(jsonLd);
    const JSON_LD = "JSON-LD author.name";
    const CITATION = 'meta[name="citation_author"]';
    [].concat(primary?.author || []).forEach((author) => {
      if (typeof author === "string") return add(author, JSON_LD, 120);
      [].concat(author?.name || []).forEach((name) => add(name, JSON_LD, 120, null, hasType(author, /Organization$/)));
    });
    document.querySelectorAll(CITATION).forEach((el) => add(el.content, CITATION, 115));
    document.querySelectorAll('meta[name="author"]').forEach((el) => add(el.content, 'meta[name="author"]', 100));
    document.querySelectorAll('meta[property="article:author"]').forEach((el) => add(el.content, 'meta[property="article:author"]', 95));
    document.querySelectorAll('[rel~="author"]').forEach((el) => add(getTextSafely(el), '[rel="author"]', 88, el));
    document.querySelectorAll('[class*="byline" i], [class*="author" i], [class*="writer" i], [class*="journalist" i], [class*="reporter" i], [class*="contributor" i], [id*="byline" i], [id*="author" i]').forEach((el) => {
      if (!el.closest("nav, footer")) add(getTextSafely(el), "author/byline class or id", 78, el);
    });
    const nearby = document.querySelectorAll("article p, main p, article span, main span");
    for (const el of Array.from(nearby).slice(0, 120)) {
      const match = getTextSafely(el).match(/^(?:By|Written by|Author:)\s+(.{2,100})$/i);
      if (match) add(match[1], "visible byline pattern", 72, el);
    }

    const structured = /^(?:JSON-LD|meta)/;
    candidates.forEach((candidate) => {
      const isOrganization = candidate.organization || isLikelyOrganization(candidate.raw);
      candidate.people = candidate.organization ? [] : splitAuthors(candidate.raw);
      if (!candidate.people.length && structured.test(candidate.source) && isOrganization && !NON_AUTHOR_WORDS.test(candidate.raw)) {
        candidate.organizationName = candidate.raw;
      }
      candidate.score = candidate.organizationName ? candidate.baseScore - 45 : scoreAuthorCandidate({
        ...candidate,
        // Korean bylines often carry an e-mail address, which must not count against the reporter.
        value: koreanReporters(candidate.raw).join("; ") || candidate.raw
      });
      if (candidate.people.length && /^by\s|기자(?![가-힣])/i.test(candidate.raw)) candidate.score += 5;
    });
    const usable = candidates.filter((candidate) => candidate.score > 20 && (candidate.people.length || candidate.organizationName));
    usable.sort((a, b) => b.score - a.score);
    const best = usable[0];
    const groupable = best && (best.source === JSON_LD || best.source === CITATION || best.source === '[rel="author"]' || best.source.startsWith("meta"));
    const chosen = groupable
      ? candidates.filter((candidate) => candidate.source === best.source && usable.includes(candidate))
      : best ? [best] : [];
    const seen = new Set();
    const value = chosen.flatMap((candidate) => candidate.organizationName
      ? [{ name: candidate.organizationName, type: "organization" }]
      : candidate.people.map((name) => ({ name, type: "person" })))
      .filter(({ name }) => !seen.has(comparable(name)) && seen.add(comparable(name)));
    return {
      value,
      source: best?.source || "no author found",
      candidates: candidates.map(({ value: text, source, score }) => ({ value: text, source, score })).sort((a, b) => b.score - a.score)
    };
  }

  function parseDate(value) {
    const raw = normalizeWhitespace(value);
    if (!raw) return null;
    const cleaned = raw.replace(/^(?:published|posted|updated|last updated|date)\s*:?\s*/i, "").replace(/(\d)(st|nd|rd|th)\b/gi, "$1");
    const make = (year, month, day) => {
      const [y, m, d] = [Number(year), Number(month) || null, Number(day) || null];
      if (m && m > 12) return null;
      if (d && d > new Date(y, m, 0).getDate()) return null;
      return { year: y, month: m, day: m ? d : null, raw };
    };
    const month = (name) => MONTH_NAMES.indexOf(name.slice(0, 3).toLowerCase()) + 1;
    const M = "(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|June?|July?|Aug(?:ust)?|Sept?(?:ember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\\.?";
    const Y = "((?:19|20)\\d{2})";
    const find = (pattern) => cleaned.match(new RegExp(pattern, "i"));
    let match;
    let found = null;
    // A time may follow the day directly (2026-12-15T09:30), so only a further digit is excluded.
    if ((match = find(`(?<!\\d)${Y}\\s*[-/.]\\s*(\\d{1,2})\\s*[-/.]\\s*(\\d{1,2})(?!\\d)`))) found = make(match[1], match[2], match[3]);
    if (!found && (match = find(`(?<!\\d)${Y}\\s*년\\s*(\\d{1,2})\\s*월(?:\\s*(\\d{1,2})\\s*일)?`))) found = make(match[1], match[2], match[3]);
    if (!found && (match = cleaned.match(/^((?:19|20)\d{2})(\d{2})(\d{2})$/))) found = make(match[1], match[2], match[3]);
    if (!found && (match = find(`\\b${M}\\s+(\\d{1,2}),?\\s+${Y}\\b`))) found = make(match[3], month(match[1]), match[2]);
    if (!found && (match = find(`\\b(\\d{1,2})\\s+${M},?\\s+${Y}\\b`))) found = make(match[3], month(match[2]), match[1]);
    if (!found && (match = find(`\\b${M},?\\s+${Y}\\b`))) found = make(match[2], month(match[1]));
    if (!found && (match = cleaned.match(/^((?:19|20)\d{2})\s*[-/.]\s*(\d{1,2})\.?$/))) found = make(match[1], match[2]);
    if (!found && (match = find(`(?<!\\d)${Y}(?!\\d)`))) found = make(match[1]);
    return found;
  }

  function extractDate(jsonLd) {
    const candidates = [];
    const published = primaryItem(jsonLd)?.datePublished || jsonLd.find((item) => item.datePublished)?.datePublished;
    addCandidate(candidates, published, "JSON-LD datePublished", 120);
    [
      ['meta[property="article:published_time"]', 112],
      ['meta[name="citation_publication_date"], meta[name="citation_date"]', 108],
      ['meta[name="DC.date"], meta[name="dcterms.date"]', 100]
    ].forEach(([selector, score]) => addCandidate(candidates, meta(selector), selector, score));
    document.querySelectorAll("time[datetime]").forEach((el) => addCandidate(candidates, el.getAttribute("datetime"), "time[datetime]", 90, el));
    document.querySelectorAll('[class*="date" i], [class*="published" i], [class*="posted" i], [id*="date" i], [id*="published" i]').forEach((el) => {
      if (!el.closest("footer, nav")) addCandidate(candidates, getTextSafely(el), "date/published/posted class or id", 65, el);
    });
    const bodyStart = normalizeWhitespace((document.querySelector("article, main") || document.body)?.innerText || "").slice(0, 2500);
    const patterns = [
      /(?:19|20)\d{2}\s*년\s*\d{1,2}\s*월\s*\d{1,2}\s*일/,
      /\b(?:19|20)\d{2}\.\s*\d{1,2}\.\s*\d{1,2}(?!\d)/,
      /\b(?:19|20)\d{2}[-/](?:0?[1-9]|1[0-2])[-/](?:0?[1-9]|[12]\d|3[01])\b/,
      /\b(?:January|February|March|April|May|June|July|August|September|October|November|December)\s+\d{1,2},?\s+(?:19|20)\d{2}\b/i,
      /\b\d{1,2}\s+(?:January|February|March|April|May|June|July|August|September|October|November|December)\s+(?:19|20)\d{2}\b/i
    ];
    for (const pattern of patterns) {
      const match = bodyStart.match(pattern);
      if (match) { addCandidate(candidates, match[0], "near-body date pattern", 48); break; }
    }
    candidates.forEach((candidate) => {
      candidate.parsed = parseDate(candidate.value);
      candidate.score = candidate.baseScore + (candidate.parsed ? 10 : -100);
      delete candidate.element;
      delete candidate.baseScore;
    });
    candidates.sort((a, b) => b.score - a.score);
    const best = candidates.find((candidate) => candidate.parsed);
    return { value: best?.parsed || null, source: best?.source || "no publication date found", candidates: candidates.map(({ parsed, ...item }) => item) };
  }

  function normalizeDoi(value) {
    let text = normalizeWhitespace(value);
    try { text = decodeURIComponent(text); } catch (_) { /* keep the raw text */ }
    const match = text.match(/10\.\d{4,9}\/[^\s"<>?#]+/);
    return match ? match[0].replace(/[.,;]+$/, "") : "";
  }

  function extractJournal() {
    const name = (key) => meta(`meta[name="${key}" i]`);
    const first = name("citation_firstpage");
    const last = name("citation_lastpage");
    // Links in the page body are ignored: they are usually the paper's own references.
    const doi = normalizeDoi(name("citation_doi")) || normalizeDoi(name("prism.doi"))
      || normalizeDoi(name("dc.identifier"))
      || (/(^|\.)doi\.org$/.test(location.hostname) || /\/doi\//.test(location.pathname) ? normalizeDoi(location.pathname.replace(/\/(?:full|abstract|pdf|epdf)\/?$/, "")) : "");
    return {
      journal: name("citation_journal_title") || name("prism.publicationname"),
      volume: name("citation_volume") || name("prism.volume"),
      issue: name("citation_issue") || name("prism.number"),
      pages: first && last && first !== last ? `${first}–${last}` : first || name("citation_article_number"),
      doi
    };
  }

  // Title words written with a capital in running text, and those also seen in lower case.
  function titleWordEvidence(title) {
    const text = Array.from(document.querySelectorAll("p")).slice(0, 200).map((el) => el.textContent).join(" \n ");
    const inText = new Set(text.match(/(?<=[a-z,;] )[A-Z][\w'’-]*/g) || []);
    const lower = new Set(text.match(/\b[a-z][\w'’-]*/g) || []);
    const words = title.match(/[A-Za-z][\w'’-]*/g) || [];
    return words.filter((word) => inText.has(word) && !lower.has(word.toLowerCase()));
  }

  function inferPageType(jsonLd) {
    const types = jsonLd.flatMap((item) => Array.isArray(item["@type"]) ? item["@type"] : [item["@type"]]).filter(Boolean).join(" ");
    const host = location.hostname;
    if (/ScholarlyArticle/i.test(types) || meta('meta[name="citation_journal_title"]')) return "academic";
    if (/NewsArticle|ReportageNewsArticle/i.test(types)) return "news";
    if (/BlogPosting/i.test(types)) return "blog";
    if (/Article/i.test(types) || document.querySelector("article")) return "article";
    if (/\.(gov|go\.[a-z]{2})$/i.test(host) || /\bgovernment\b/i.test(types)) return "government";
    return "generic webpage";
  }

  function extractPageData() {
    const jsonLd = parseJsonLd();
    const website = extractWebsiteName(jsonLd);
    const title = extractTitle(jsonLd, website.value);
    const authors = extractAuthors(jsonLd, website.value);
    const date = extractDate(jsonLd);
    const publisher = extractPublisher(jsonLd, website.value);
    return {
      title: title.value,
      authors: authors.value,
      date: date.value,
      year: date.value?.year || null,
      websiteName: website.value,
      publisher: publisher.value,
      url: location.href,
      accessedDate: new Date().toISOString(),
      ...extractJournal(),
      properNouns: titleWordEvidence(title.value),
      pageType: inferPageType(jsonLd),
      debug: {
        titleSource: title.source,
        authorSource: authors.source,
        dateSource: date.source,
        websiteSource: website.source,
        publisherSource: publisher.source,
        titleCandidates: title.candidates,
        authorCandidates: authors.candidates,
        dateCandidates: date.candidates
      }
    };
  }

  root.APAExtractor = {
    extractPageData,
    extractTitle,
    extractAuthors,
    extractDate,
    extractWebsiteName,
    extractPublisher,
    parseJsonLd,
    cleanTitle,
    cleanAuthor,
    parseDate,
    normalizeDoi,
    scoreTitleCandidate,
    scoreAuthorCandidate,
    isLikelyPersonName,
    getTextSafely,
    normalizeWhitespace
  };
})(typeof globalThis !== "undefined" ? globalThis : window);

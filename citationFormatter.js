(function (root) {
  "use strict";

  const MONTHS = [
    "January", "February", "March", "April", "May", "June",
    "July", "August", "September", "October", "November", "December"
  ];

  function normalize(value) {
    return String(value || "").replace(/\s+/g, " ").trim();
  }

  function escapeHTML(text) {
    return String(text || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#039;");
  }

  const PROPER = new Set(("january february march april june july august september october november december "
    + "monday tuesday wednesday thursday friday saturday sunday "
    + "africa african america american asia asian australia australian brazil britain british canada canadian china chinese "
    + "europe european france french german germany greek india indian indonesia iran iraq ireland irish israel italian italy "
    + "japan japanese korea korean mexico russia russian spain spanish taiwan turkey ukraine vietnam london paris seoul tokyo "
    + "christian islam islamic jewish muslim google microsoft apple facebook youtube wikipedia english latin i").split(" "));
  const ACRONYMS = /^(?:API|AI|APA|DOI|HTML|CSS|JSON|URL|URI|USA|US|UK|EU|UN|WHO|NASA|DNA|RNA|HIV|AIDS|COVID-19|[A-Z]\d+|\d+[A-Z]+)$/;

  // Converts all-caps or Title Case headlines. The result is shown in an editable field,
  // because proper nouns cannot be recognised with certainty.
  function toSentenceCase(title, properNouns) {
    const value = normalize(title);
    if (!value) return "Untitled page";
    const letters = value.match(/[A-Za-z]/g) || [];
    const allCaps = letters.length >= 8
      && letters.filter((letter) => letter === letter.toUpperCase()).length / letters.length >= 0.72;
    const major = (value.match(/[A-Za-z][\w'’-]*/g) || []).filter((word) => word.length >= 4).slice(1);
    const titleCase = major.length >= 2 && major.filter((word) => /^[A-Z]/.test(word)).length / major.length >= 0.7;
    if (!allCaps && !titleCase) return value;

    const keep = new Set(properNouns || []);
    let start = true;
    return value.split(" ").map((token) => {
      const result = token.replace(/[A-Za-z\d][\w'’]*(?:-[\w'’]+)*/, (word) => {
        const isStart = start;
        start = false;
        if (ACRONYMS.test(word)) return word;
        if (!allCaps && (/^[A-Z\d-]{2,}s?$/.test(word) || /[a-z][A-Z]/.test(word))) return word;
        if (!allCaps && keep.has(word)) return word;
        const lowered = word.toLowerCase();
        const stem = lowered.replace(/['’]s$/, "");
        return isStart || PROPER.has(stem) ? lowered.charAt(0).toUpperCase() + lowered.slice(1) : lowered;
      });
      if (/[:?!.—–]["”’)]*$/.test(token) && !/^(?:vs|v|st|dr|mr|mrs|ms|no)\.$/i.test(token)) start = true;
      return result;
    }).join(" ");
  }

  const PARTICLES = /^(?:van|von|der|den|de|del|della|di|da|dos|du|la|le|ten|ter|bin|ibn|al)$/;
  const SUFFIXES = /^(?:Jr\.?|Sr\.?|II|III|IV)$/i;

  function initialsOf(given) {
    return given
      .replace(/\.(?=\S)/g, ". ")
      .split(/\s+/)
      .map((part) => part.split("-")
        .map((piece) => piece.replace(/[^\p{L}\p{M}]/gu, ""))
        .filter(Boolean)
        .map((piece) => `${piece.charAt(0).toUpperCase()}.`)
        .join("-"))
      .filter(Boolean)
      .join(" ");
  }

  function formatPersonName(name) {
    const value = normalize(name);
    if (!value || /[\u3040-\u30ff\u3131-\uD79D\u4e00-\u9fff]/.test(value)) return value;
    if (/\b(University|Institute|Ministry|Department|Agency|Association|Company|Council|Organization|Organisation|Foundation|Committee|Bureau|Inc\.?|Ltd\.?|Team|Staff)(?!\w)/i.test(value)) {
      return value;
    }
    let last;
    let given;
    let suffix = "";
    if (value.includes(",")) {
      const pieces = value.split(/\s*,\s*/).filter(Boolean);
      if (pieces.length > 1 && SUFFIXES.test(pieces[pieces.length - 1])) suffix = pieces.pop();
      if (pieces.length !== 2) return value;
      [last, given] = pieces;
    } else {
      const parts = value.split(/\s+/);
      if (parts.length < 2 || parts.length > 6) return value;
      if (SUFFIXES.test(parts[parts.length - 1])) suffix = parts.pop();
      if (parts.length < 2) return value;
      let split = parts.length - 1;
      while (split > 1 && PARTICLES.test(parts[split - 1])) split -= 1;
      last = parts.slice(split).join(" ");
      given = parts.slice(0, split).join(" ");
    }
    return `${last}, ${initialsOf(given)}${suffix ? `, ${suffix}` : ""}`.trim();
  }

  function formatAuthors(authors) {
    const list = Array.isArray(authors)
      ? authors
      : String(authors || "").split(/\s*(?:;|\band\b|&)\s*/i);
    const formatted = list.map((author) => {
      const name = typeof author === "object" ? author.name : author;
      const organization = typeof author === "object" && author.type === "organization";
      return organization ? normalize(name) : formatPersonName(name);
    }).filter(Boolean);
    if (formatted.length === 0) return "";
    if (formatted.length === 1) return formatted[0];
    if (formatted.length === 2) return `${formatted[0]}, & ${formatted[1]}`;
    if (formatted.length > 20) {
      return `${formatted.slice(0, 19).join(", ")}, . . . ${formatted[formatted.length - 1]}`;
    }
    return `${formatted.slice(0, -1).join(", ")}, & ${formatted[formatted.length - 1]}`;
  }

  function formatDate(date) {
    if (!date || date === "n.d." || !date.year) return "n.d.";
    const year = String(date.year);
    const month = Number(date.month);
    const day = Number(date.day);
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return `${year}, ${MONTHS[month - 1]} ${day}`;
    }
    if (month >= 1 && month <= 12) return `${year}, ${MONTHS[month - 1]}`;
    return year;
  }

  function formatRetrievalDate(date) {
    const value = date instanceof Date ? date : new Date(date || Date.now());
    if (Number.isNaN(value.getTime())) return "";
    return `${MONTHS[value.getMonth()]} ${value.getDate()}, ${value.getFullYear()}`;
  }

  function comparable(value) {
    return normalize(value).toLocaleLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
  }

  function shouldOmitWebsiteName(author, websiteName) {
    const authorText = Array.isArray(author)
      ? author.map((item) => typeof item === "object" ? item.name : item).join(" ")
      : typeof author === "object" ? author.name : author;
    return Boolean(authorText && websiteName && comparable(authorText) === comparable(websiteName));
  }

  function doiUrl(doi) {
    const value = normalize(doi).replace(/^(?:https?:\/\/(?:dx\.)?doi\.org\/|doi:\s*)/i, "");
    return value ? `https://doi.org/${value}` : "";
  }

  function withPeriod(markup, text) {
    return /[.!?]["”’]?$/.test(text) ? markup : `${markup}.`;
  }

  function buildParts(data, html) {
    const safe = (text) => html ? escapeHTML(text) : text;
    const italic = (text) => html ? `<i>${escapeHTML(text)}</i>` : `*${text}*`;
    const authors = formatAuthors(data.authors || data.author);
    const journal = normalize(data.journal);
    const date = journal && data.date?.year ? String(data.date.year) : formatDate(data.date);
    const title = normalize(data.title) || "Untitled page";
    const website = normalize(data.websiteName);
    const url = normalize(data.url);
    const titlePart = withPeriod(journal ? safe(title) : italic(title), title);
    const parts = authors
      ? [withPeriod(safe(authors), authors), `(${safe(date)}).`, titlePart]
      : [titlePart, `(${safe(date)}).`];

    if (journal) {
      const volume = normalize(data.volume);
      const issue = normalize(data.issue);
      const pages = normalize(data.pages).replace(/(\d)\s*[-–—]\s*(?=[A-Za-z]?\d)/g, "$1–");
      let source = italic(journal);
      if (volume) source += `, ${italic(volume)}`;
      if (issue) source += `${volume ? "" : ", "}(${safe(issue)})`;
      if (pages) source += `, ${safe(pages)}`;
      parts.push(`${source}.`);
    } else if (website && !shouldOmitWebsiteName(data.authors || data.author, website)) {
      parts.push(withPeriod(safe(website), website));
    }

    const doi = doiUrl(data.doi);
    if (doi) parts.push(safe(doi));
    else if (url && data.includeRetrievalDate) {
      parts.push(`Retrieved ${safe(formatRetrievalDate(data.accessedDate))}, from ${safe(url)}`);
    } else if (url) parts.push(safe(url));
    return parts.join(" ").replace(/\s+/g, " ").trim();
  }

  function formatAPA7Plain(data) {
    return buildParts(data || {}, false);
  }

  function formatAPA7HTML(data) {
    return buildParts(data || {}, true);
  }

  root.CitationFormatter = {
    formatAPA7Plain,
    formatAPA7HTML,
    formatAuthors,
    formatDate,
    toSentenceCase,
    formatRetrievalDate,
    shouldOmitWebsiteName,
    escapeHTML
  };
})(typeof globalThis !== "undefined" ? globalThis : window);

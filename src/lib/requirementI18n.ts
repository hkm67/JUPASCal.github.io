// Localise the English requirement/advisory text that JUPAS scrapes carry —
// the elective-pool notes shown in the eligibility rows ("Level 3 in one
// elective subject from: …", "Category A subject (excluding M1/M2)", "Any") and
// the advisory admission notes ("Good results in Chinese/English preferred").
// Elective notes are template-shaped, so we pattern-translate them and localise
// the subject names inside; the free-text advisory notes come from a small
// hand-authored dictionary. Both fall back to the English string when unmatched
// (advisory strictly so — never franken-translate a sentence we don't know).
import type { Lang } from "./i18n";
import { localizedShortSubject } from "./subjectsI18n";
import { SUBJECTS } from "./strings";

// Subject names as they appear in scraped notes → canonical key for localisation.
const NOTE_SUBJECT_ALIAS: Record<string, string> = {
  "Mathematics (Extended Part) Module I or Module II": "Mathematics Extended Part (Module 1 or 2)",
  "Mathematics Extended Module 1 or 2": "Mathematics Extended Part (Module 1 or 2)",
  "Mathematics (Extended Module 1 or Module 2)": "Mathematics Extended Part (Module 1 or 2)",
  "M1 (Calculus and Statistics)": "Mathematics Extended Part (Module 1)",
  "M2 (Algebra and Calculus)": "Mathematics Extended Part (Module 2)",
  "M1": "Mathematics Extended Part (Module 1)",
  "M2": "Mathematics Extended Part (Module 2)",
  "Combined Science (Biology and Physics)": "Combined Science: Biology + Physics",
  "ICT": "Information and Communication Technology",
};
// Note-only phrases with no canonical subject key → direct Chinese display.
const NOTE_PHRASE_ZH: Record<string, string> = {
  "Combined Science with Chemistry": "組合科學（含化學）",
  "Combined Science with Physics": "組合科學（含物理）",
  "Combined Science with Biology": "組合科學（含生物）",
  "Combined Science": "組合科學",
  "Technology and Living": "科技與生活",
  "Business Accounting and Financial Studies": "企業、會計與財務概論",
  "(Accounting)": "（會計）",
  "(Business Management)": "（企業管理）",
};

// [English, Chinese] replacement pairs, longest-English-first so multi-word /
// combined-science names win over their substrings.
const SUBJECT_PAIRS: [string, string][] = (() => {
  const seen = new Set<string>();
  const pairs: [string, string][] = [];
  for (const [en, zh] of Object.entries(NOTE_PHRASE_ZH)) {
    seen.add(en);
    pairs.push([en, zh]);
  }
  for (const [en, canon] of Object.entries(NOTE_SUBJECT_ALIAS)) {
    if (seen.has(en)) continue;
    seen.add(en);
    pairs.push([en, localizedShortSubject(canon, "zh")]);
  }
  for (const en of Object.keys(SUBJECTS)) {
    if (seen.has(en)) continue;
    seen.add(en);
    pairs.push([en, localizedShortSubject(en, "zh")]);
  }
  return pairs.sort((a, b) => b[0].length - a[0].length);
})();

// Localise the subject names inside a list string, preserving separators, then
// translate the connectors (/, and, or, comma) to their Chinese forms.
function localizeSubjectsInline(text: string, lang: Lang): string {
  if (lang !== "zh") return text;
  let out = text;
  for (const [en, zh] of SUBJECT_PAIRS) {
    if (out.includes(en)) out = out.split(en).join(zh);
  }
  return out
    .replace(/\s*\/\s*/g, "／")
    .replace(/,?\s+or\s+/gi, "或")
    .replace(/\s+and\s+/gi, "和")
    .replace(/,\s*/g, "、")
    .replace(/\s+（/g, "（")
    .replace(/[\s.*]+$/, "")
    .trim();
}

// Fixed elective phrases (exact match).
const FIXED_ZH: Record<string, string> = {
  "university baseline": "大學基本要求",
  "any": "任何選修科",
  "one of the following": "以下其中一科",
};

/** Elective-pool note shown in an eligibility row. Templates + subject-list
 *  fallback; unknown strings fall through the inline subject localiser. */
export function localizeElectiveNote(note: string | null | undefined, lang: Lang): string {
  const raw = (note ?? "").trim();
  if (!raw || lang !== "zh") return raw;
  const norm = raw.toLowerCase().replace(/\s+/g, " ");
  if (FIXED_ZH[norm]) return FIXED_ZH[norm];

  if (/^category a subject \(excluding m1\/m2\)$/i.test(raw)) return "甲類選修科（M1／M2 除外）";

  let m: RegExpMatchArray | null;
  m = raw.match(/^Level (\d) in any (two |one )?elective subjects\b(.*)$/i);
  if (m) {
    const cnt = m[2]?.trim() === "two" ? "兩科" : "";
    const except = /other languages/i.test(m[3]) ? "（「其他語言」除外）" : "";
    return `任何${cnt}選修科取得 Lv.${m[1]}${except}`;
  }
  m = raw.match(/^Level (\d) in one elective subject from:\s*(.+)$/i);
  if (m) return `以下其中一科選修取得 Lv.${m[1]}：${localizeSubjectsInline(m[2], lang)}`;
  m = raw.match(/^Level (\d) in two elective subjects?:\s*(.+)$/i);
  if (m) return `以下兩科選修取得 Lv.${m[1]}：${localizeSubjectsInline(m[2], lang)}`;
  m = raw.match(/^Level (\d) or above in one of the following subjects?:\s*(.+)$/i);
  if (m) return `以下其中一科取得 Lv.${m[1]} 或以上：${localizeSubjectsInline(m[2], lang)}`;
  m = raw.match(/^Level (\d) or above in two of the following subjects?:\s*(.+)$/i);
  if (m) return `以下兩科取得 Lv.${m[1]} 或以上：${localizeSubjectsInline(m[2], lang)}`;
  m = raw.match(/^One elective subject must be (.+)$/i);
  if (m) return `其中一科選修必須為${localizeSubjectsInline(m[1], lang)}`;
  m = raw.match(/^Any (\d+) other subjects?$/i);
  if (m) return `任何其他 ${m[1]} 科`;
  m = raw.match(/^Level (\d) or above in (.+)$/i);
  if (m) return `${localizeSubjectsInline(m[2], lang)}取得 Lv.${m[1]} 或以上`;
  m = raw.match(/^Level (\d) in (.+)$/i);
  if (m) return `${localizeSubjectsInline(m[2], lang)}取得 Lv.${m[1]}`;
  m = raw.match(/^One of:\s*(.+)$/i);
  if (m) return `以下其中一科：${localizeSubjectsInline(m[1], lang)}`;
  m = raw.match(/^in\s+(.+)$/i);
  if (m) return localizeSubjectsInline(m[1], lang);

  // Bare subject list ("Physics", "Biology/Chemistry", "M1/…(Module 2)").
  return localizeSubjectsInline(raw, lang);
}

// Advisory admission notes (jupas_requirements.notes) — hand-translated.
const ADVISORY_ZH: Record<string, string> = {
  // Published 2027 eligibility, scoring and benchmark caveats.
  "the programme is subject to university approval.":
    "此課程尚待大學批准。",
  "veterinary experience and other non-academic criteria require separate review.":
    "獸醫相關經驗及其他非學術要求須另作評核。",
  "hkbu's 2027 entrance table and calculator exclude applied learning. jupas still mentions a list to be provided.":
    "浸大 2027 年入學要求表及計分器均不接納應用學習科目，聯招網頁仍列明將提供認可科目名單。",
  "the school of communication still links to its 2026 apl list. this estimate follows hkbu's 2027 entrance table and public calculator.":
    "傳理學院網頁仍連結至 2026 年的應用學習科目名單。此估算依據浸大 2027 年入學要求表及公開計分器。",
  "hkbu's 2027 calculator gives extra weight to some applied learning subjects. the 2026 comparison uses the standard conversion where historical course weights are unavailable.":
    "浸大 2027 年計分器會為部分應用學習科目加權。如未有公布往年的科目比重，2026 年分數比較會採用一般換算方法。",
  "jupas and hkbu's programme page list nine eligible applied learning courses. hkbu's calculator accepts only three for entry. this estimate follows the published list.":
    "聯招及浸大課程網頁列出九個符合入學要求的應用學習科目，浸大計分器只接納其中三個。此估算依據已公布的九科名單。",
  "cuhk may award bonuses for extra electives up to the seventh subject. its public calculator omits these bonuses and cuhk does not publish the amounts.":
    "中大或會為額外選修科目加分，最多計至第七科。公開計分器並未計入這些額外分數，中大亦未公布加分幅度。",
  "this estimate uses at most one other language. cuhk identifies one language for the second elective but does not confirm whether extra languages can also contribute points.":
    "此估算最多計算一科其他語言。中大列明可用一科其他語言作第二科選修科，尚未確認額外語言科目能否同時計分。",
  "cuhk may consider a mathematics level 4 exceptionally on a case-by-case basis.":
    "中大或會因應個別情況，酌情考慮數學科達第 4 級的申請人。",
  "cuhk lists robotics as a new programme on page 7 of its 2027 handbook.":
    "中大在 2027 年入學手冊第 7 頁列明機器人學為新課程。",
  "m1/m2 cannot fill an elective requirement. with five graded subjects we add half the module score, as in cuhk’s calculator. the faculty faq also mentions a higher grade condition. confirm with the faculty if the module does not exceed your weakest grade. with six subjects we average the weakest score with a higher module score.":
    "M1／M2 不能代替必修的選修科。如有五科等級成績，按中大計分器的做法另加延伸單元分數的一半。醫學院常見問題亦提及成績須較高。如延伸單元成績不高於最低分的一科，請向醫學院確認。如有六科，則以較高分的延伸單元與最低分科目的平均分取代該科分數。",
  "hkust accepts design and applied technology as the required elective. the jupas table omits it. confirm with hkust if relying on this route.":
    "科大接納設計與應用科技為指定選修科，但聯招表格未列出此科。如需以此科符合要求，請向科大確認。",
  "retaken subjects attract a deduction. its size is unpublished and is excluded from this score.":
    "重考科目會被扣分。院校未公布扣分幅度，此估算未有扣分。",
  "hku lists english level 4 as the standard. level 3 is subject to individual consideration.":
    "港大列明英國語文科的標準要求為第 4 級。第 3 級的申請須作個別考慮。",
  "hkumed uses the latest attempt per subject in 2025–2027, with a 10% retake deduction. m1 and m2 count as one subject.":
    "港大醫學院採用 2025 至 2027 年期間各科最近一次的成績，重考科目扣分 10%。M1 和 M2 視為同一科。",
  "the hku feed lists best attempts. this score follows hkumed’s programme instructions.":
    "港大計分器資料列明採用最佳成績。此估算按港大醫學院的課程指引計算。",
  "only first-attempt 2027 results are considered. this provision is subject to approval.":
    "只考慮 2027 年首次應考的成績。此規定尚待批准。",
  "lingnan's 2026 calculator accepts two language electives despite an error message stating a one-language limit. confirm with lingnan if relying on two languages for entry.":
    "嶺大 2026 年計分器雖然提示最多一科其他語言，但實際接納兩科語言作選修科。如需以兩科語言符合入學要求，請向嶺大確認。",
  "lingnan lists accepted 2027 applied learning courses and weights. the estimate uses the 2026 calculator's grade conversion and counts one course for entry and up to two for scoring.":
    "嶺大已列出 2027 年認可的應用學習科目及比重。此估算沿用 2026 年計分器的等級換算方法，入學要求計一科，計分最多計兩科。",
  "the 2027 estimate retains the 2026 calculator’s 1.25 weighting for category c pending confirmation in the new calculator.":
    "在新版計分器確認前，2027 年估算沿用 2026 年計分器的丙類科目 1.25 倍比重。",
  "lingnan lists kol marketing and generative ai. edb lists it for the 2028 exam, so it is excluded from 2027 results.":
    "嶺大列出「KOL Marketing and Generative AI」，教育局則將此科列為 2028 年考試科目，因此不計入 2027 年成績。",
  "the 2027 table names interior and event spatial design. edb code 668 is called interior and exhibition design for the 2027 exam.":
    "2027 年表格列出的「Interior and Event Spatial Design」，在教育局 2027 年考試科目名單中稱為「Interior and Exhibition Design」（編號 668）。",
  "with four scored subjects and attained csd, eduhk's calculator shows one extra point. this estimate follows eduhk's published rule that csd earns no points.":
    "如有四科計分成績及公民與社會發展科達標，教大計分器會額外計 1 分。此估算按教大公布的規則，公民與社會發展科不計分。",
  "a second elective may help selection. the university does not specify bonus points.":
    "第二科選修科或有助獲取錄，院校未列明額外分數。",
  "other languages can meet the elective requirement. chu hai does not specify their points in the score table.":
    "其他語言可符合選修科要求。珠海學院未在計分表列明換算分數。",
  "hsuhk's programme page still labels its weighting table 2026–27. confirm the current weights before applying.":
    "恒大課程網頁的科目比重表仍標示為 2026–27 年度。報讀前請確認最新比重。",
  "hsuhk accepts other languages for entry. its published best 5 scale does not give language conversion points.":
    "恒大接納其他語言作入學資格，但公布的最佳五科計分表未列明語言成績的換算分數。",
  "the estimate maps applied learning results to levels 2, 3 and 4. hsuhk does not specify these conversions in the weighting table.":
    "此估算將應用學習成績換算為第 2、3、4 級。恒大的科目比重表未列明換算方法。",
  "an applied learning pass can meet the entrance requirement. the weighted score counts category a and m1/m2 only.":
    "應用學習達標可符合入學要求，加權分數只計甲類科目及 M1／M2。",
  "interview performance can affect selection. the calculation covers the published academic score only.":
    "面試表現或會影響甄選。此估算只計算已公布的學術成績部分。",
  "tung wah college considers other languages individually. check whether your result can count as an elective.":
    "東華學院會個別考慮其他語言成績。請確認能否以你的成績符合選修科要求。",
  "tung wah college accepts applied learning for entry but gives no applied learning points in the 2026 score table.":
    "東華學院接納應用學習作入學資格，但 2026 年計分表未為應用學習列出分數。",
  "jupas accepts integrated or combined science from 2012–2023. this estimate applies the level 3 science minimum to those earlier subjects.":
    "聯招接納 2012 至 2023 年的綜合科學或組合科學成績。本估算採用理科的最低要求，即第 3 級。",
  "nursing requires 2 category a electives at level 3 or above. m1 or m2 can fill one place. other languages can raise the score but cannot meet this requirement.":
    "護理課程要求 2 科甲類選修科達第 3 級或以上，M1 或 M2 可計作其中一科。其他語言可提高分數，但不能用作符合這項要求。",
  "thei also lists chinese for the service industry and practical chinese in hospitality. check alternative chinese qualifications with the institution.":
    "THEi 亦列出「Chinese for the Service Industry」及「Practical Chinese in Hospitality」。其他中文資歷的認可詳情請向院校查詢。",
  "uowchk lists category a and b points and the admitted average without a full subject selection formula. best 5 is an estimate.":
    "香港伍倫貢學院列出甲類及乙類科目的分數和取錄平均分，但未公布完整的選科計分方法。最佳五科分數只屬估算。",
  "uowchk accepts m1/m2, applied learning or other languages as an elective only for a relevant discipline. confirm that the subject is relevant before relying on this result.":
    "香港伍倫貢學院只接納與學科相關的 M1／M2、應用學習或其他語言作選修科。請先確認科目是否相關。",
  "hksyu considers one relevant applied learning subject. check course relevance with the university.":
    "樹仁大學會考慮一科相關的應用學習科目。請向大學確認課程是否相關。",
  "hksyu lists grade b for french, german and spanish. this estimate uses b2. confirm b1 results with the university.":
    "樹仁大學列明法語、德語及西班牙語的要求為 B 級。此估算採用 B2 級。如取得 B1 級，請向大學確認。",
  "the department gives additional consideration to level 4 or above in m1, m2 or ict without specifying bonus points.":
    "學系會額外考慮 M1、M2 或資訊及通訊科技達第 4 級或以上的成績，未列明額外分數。",
  "hkmu lists the 2026 results under jssu75. the jupas score table lists the same robotics and automation engineering results under js9775.":
    "都大列出 JSSU75 的 2026 年取錄成績。聯招分數表以原編號 JS9775 列出機械人與自動化工程課程的相同成績。",
  "uowchk identifies the jupas admission score as the average hkdse score.":
    "香港伍倫貢學院確認聯招所列的取錄分數為香港中學文憑試平均分。",
  "hksyu gives a reference average of 16.4 for its 2027 admissions exercise. the source does not identify a 2026 jupas intake for this new code.":
    "樹仁大學提供的 2027 年招生參考平均分為 16.4。資料未顯示這個新課程編號在 2026 年曾經透過聯招取錄學生。",
  "good results in chinese language and english language subjects are preferred.":
    "優先考慮中文及英文科成績良好的申請人。",
  "high choice banding in jupas application is preferred.":
    "優先考慮在 JUPAS 申請中將本課程列於較高選擇位置的申請人。",
  "applicants who have obtained level 2 or above in chinese literature will have an advantage.":
    "中國文學科取得 Lv.2 或以上的申請人會較佔優。",
  "level 3 or above in mathematics (extended module 1 or module 2) is preferred (but not required).":
    "優先考慮數學延伸部分（單元一或二）取得 Lv.3 或以上者（非必須）。",
  "level 3 or above in mathematics extended part (module 1 or 2) is preferred (but not required).":
    "優先考慮數學延伸部分（單元一或二）取得 Lv.3 或以上者（非必須）。",
  "level 3 or above in mathematics extended part (module 1 or 2) is preferred.":
    "優先考慮數學延伸部分（單元一或二）取得 Lv.3 或以上者。",
  "preferred subjects: biology, chemistry, physics, and mathematics extended module 1 or 2.":
    "優先考慮科目：生物、化學、物理及數學延伸部分（單元一或二）。",
  "preferred subjects include biology, physics.":
    "優先考慮科目包括：生物、物理。",
  "preferred subjects include biology, chemistry, physics, mathematics (extended part) module i or module ii, or information and communication technology.":
    "優先考慮科目包括：生物、化學、物理、數學延伸部分（單元一或二）或資訊及通訊科技。",
  "* preferred subject: biology, chemistry, physics or combined science with chemistry":
    "＊優先考慮科目：生物、化學、物理或組合科學（含化學）",
  "there is no compulsory subject requirement. preferred subjects with the highest weighting for admission score calculation include:":
    "本課程沒有必修科目要求。收生計分比重最高的優先考慮科目包括：",
  "preference will be given to applicants who have obtained:":
    "優先考慮取得以下成績的申請人：",
  "preference will be given to applicants who have obtained level 4 or above in english language and biology / physics / combined science (biology and physics)* in hkdse.":
    "優先考慮在文憑試英文科取得 Lv.4 或以上，並在生物／物理／組合科學（生物、物理）＊取得良好成績的申請人。",
  "preference will be given to applicants who have obtained: level 4 or above in english language in hkdse level 3 or above in physics / chemisty / biology / combined science with physics* in hkdse":
    "優先考慮在文憑試英文科取得 Lv.4 或以上，並在物理／化學／生物／組合科學（含物理）＊取得 Lv.3 或以上的申請人。",
  "preference will be given to applicants who have obtained: level 4 or above in english language in hkdse. level 3 or above in biology or combined science with biology* in hkdse.":
    "優先考慮在文憑試英文科取得 Lv.4 或以上，並在生物或組合科學（含生物）＊取得 Lv.3 或以上的申請人。",
};

/** Advisory admission note. Dictionary-only — unknown sentences stay English
 *  rather than being partially/wrongly translated. */
export function localizeAdmissionNote(note: string | null | undefined, lang: Lang): string {
  const raw = (note ?? "").trim();
  if (!raw || lang !== "zh") return raw;
  return ADVISORY_ZH[raw.toLowerCase().replace(/\s+/g, " ")] ?? raw;
}

// Local review entry point. No saved student profiles or production data fetches.
import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import "../styles.css";
import { GradeInput } from "../components/GradeInput";
import { LangProvider, useLang } from "../lib/i18n";
import { CORE_SUBJECTS, shortSubjectName } from "../lib/subjects";
import type { StudentGrades } from "../types/jupas";
import { scoreCityU2027, type CityU2027Row, type CityU2027Scale } from "../lib/cityu2027";
import "./preview.css";

type Scores = Record<string, number>;
type Row = {
  jupas_code: string; name_en: string; name_zh: string; institution: string; url: string;
  scorer: "cityu" | null; city?: CityU2027Row; benchmark: Scores | null; original: Scores | null;
  formula: string | null; weights?: string | Scores; notes?: string; intake: string;
  score_publication: string; review: string[]; changes: string[]; basis: string;
  statistics: Record<string, Record<string, Scores>>;
  core: {subject: string; min_level: string}[]; requirements: string;
};
const catalogue: { programmes: Row[]; cityScale: CityU2027Scale; fetched: string } =
  JSON.parse(document.getElementById("catalogue")!.textContent!);
const rows = catalogue.programmes;
const schools = [...new Set(rows.map(row => row.institution))].sort();
const sample: StudentGrades = {
  ...Object.fromEntries(CORE_SUBJECTS.map((subject, i) => [subject, ["4", "5", "5", "A"][i]])),
  "elective-1:subject": "Biology", Biology: "5", "elective-2:subject": "Chemistry", Chemistry: "4",
};

function Preview() {
  const { lang, setLang } = useLang();
  const label = (en: string, zh: string) => lang === "en" ? en : zh;
  const [query, setQuery] = useState("");
  const [school, setSchool] = useState("");
  const [filter, setFilter] = useState("");
  const [code, setCode] = useState(location.hash.slice(1));
  const [grades, setGrades] = useState<StudentGrades>({});
  const [editing, setEditing] = useState(false);
  const matches = rows.filter(row =>
    (!school || row.institution === school) &&
    (!filter || (filter === "scores" ? row.scorer : filter === "new" ? row.changes.includes("new")
      : filter === "missing" ? !row.benchmark : row.review.length > 0)) &&
    [row.jupas_code, row.name_en, row.name_zh, row.institution].join(" ").toLowerCase().includes(query.trim().toLowerCase()));
  const row = matches.find(r => r.jupas_code === code) ?? matches[0];
  const result = row?.scorer === "cityu" && row.city && Object.keys(grades).length
    ? scoreCityU2027(row.city, catalogue.cityScale, grades) : null;
  const names: Record<string, string> = {
    lq: label("Lower quartile", "下四分位數"), median: label("Median", "中位數"),
    uq: label("Upper quartile", "上四分位數"), mean: label("Mean", "平均分"), admission_score: label("Admission score", "入學分數"),
  };
  const stats = (scores: Scores) => Object.entries(scores).map(([key, value]) =>
    <div key={key}><dt>{names[key] ?? key}</dt><dd>{value}</dd></div>);
  const weights = row?.city?.subject_weights_2027 ?? row?.weights;
  useEffect(() => {
    if (row && location.hash !== "#" + row.jupas_code) location.replace("#" + row.jupas_code);
  }, [row]);
  const reset = () => { setQuery(""); setSchool(""); setFilter(""); };
  return <main className="annual">
    <header><strong>JUPASCal <em>2027</em></strong>
      <span>{label("Local preview", "本機預覽")}</span>
      <button onClick={() => setLang(lang === "en" ? "zh" : "en")}>{label("繁體中文", "English")}</button>
    </header>
    <p className="notice">{label("Academic score estimates are available for CityUHK only. Other programmes show published data. Check the official requirements before applying.",
      "暫時只提供城大的學科成績估算，其他課程僅列出已公布的資料。申請前請查閱官方入學要求。")}</p>
    <div className="workspace">
    <aside>
      <div className="filters">
        <input type="search" aria-label="Search programmes" placeholder={label("Search by code or name", "輸入課程編號或名稱")} value={query} onChange={e => setQuery(e.target.value)}/>
        <select aria-label="Institution" value={school} onChange={e => setSchool(e.target.value)}>
          <option value="">{label("All institutions","所有院校")}</option>
          {schools.map(s => <option key={s}>{s}</option>)}
        </select>
        <select aria-label="View" value={filter} onChange={e => setFilter(e.target.value)}>
          <option value="">{label("All programmes", "所有課程")}</option>
          <option value="scores">{label("Try scoring","試算分數")}</option>
          <option value="missing">{label("No score data","未有分數")}</option>
          <option value="new">{label("New codes","新增編號")}</option>
          <option value="review">{label("Source differences","資料差異")}</option>
        </select>
      </div>
      <div className="count"><b>{matches.length} / {rows.length}</b> {label("programmes","個課程")}
        <button onClick={reset}>{label("Clear filters","清除篩選")}</button></div>
      <nav aria-label="Programmes">{matches.map(item => <button key={item.jupas_code}
        aria-current={row === item} onClick={() => setCode(item.jupas_code)}>
        <b>{item.jupas_code} · {item.institution}</b>
        {label(item.name_en, item.name_zh)}
      </button>)}</nav>
    </aside>
    {!row ? <article>{label("No matching programmes. Try a shorter search or clear filters.", "找不到課程，請更改搜尋字詞或清除篩選。")}</article> :
      <article>
        <div className="links"><b>{row.institution} · {row.jupas_code}</b>
          <a href={row.url} target="_blank" rel="noreferrer">JUPAS ↗</a>
          {row.benchmark && <a href={row.score_publication} target="_blank" rel="noreferrer">{label("Score source","分數來源")} ↗</a>}
        </div>
        <h1>{label(row.name_en, row.name_zh)}</h1>
        <p className="sub">{label(row.name_zh, row.name_en)}</p>
        {row.review.map(text => <p className="notice" key={text}>{text}</p>)}
        {row.scorer === "cityu" && <section className="scoring">
          <div className="controls">
            <h2>{label("2027 score estimate", "2027 年估算分數")}</h2>
            <button onClick={() => setGrades({...sample})}>{label("Load example", "載入範例")}</button>
            <button className="primary" onClick={() => setEditing(!editing)}>{editing ? label("Done","完成") : label("Edit grades","輸入成績")}</button>
          </div>
          {result && <div aria-live="polite">
            <div className="total"><strong>{result.totalScore ?? "—"}</strong>
              {result.eligible === null ? label("Needs review","須核實") : result.eligible ?
                label("Meets academic minimums","符合最低學科要求") : label("Academic minimums unmet","未符合最低學科要求")}</div>
            {result.selected.length > 0 && <p>{result.selected.map(s => shortSubjectName(s.subject) + " × " + s.multiplier).join(" · ")}</p>}
            {result.notes.map(note => <p key={note}>{note}</p>)}
          </div>}
          {editing && <GradeInput grades={grades} onChange={setGrades} onReset={() => setGrades({})}
            onCollapsedChange={collapsed => setEditing(!collapsed)}/>}
          {!result && row.jupas_code === "JS1120" && <p>{label("Subject to university approval.", "有待大學批准。")}</p>}
          <small>{label("Single sitting only. Interviews, portfolios and alternative qualifications require separate checks.",
            "僅供單次考試成績試算，面試、作品集及其他資歷須另行核實。")}</small>
        </section>}
        <section>
          <h2>{label("2026 admission scores", "2026 年收生分數")}</h2>
          {row.benchmark ? <><dl>{stats(row.benchmark)}</dl>
            {row.basis === "recalculated" && <p>{label("Recalculated using 2027 weights.","按 2027 年比重重新計算。")}</p>}</> :
            <p>{label("No published score matched this code.","未有與此課程編號相符的已公布分數。")}</p>}
          {row.original && <details><summary>{label("Original 2026 figures","2026 年原有分數")}</summary><dl>{stats(row.original)}</dl></details>}
        </section>
        <section><h2>{label("2027 entry requirements", "2027 年入學要求")}</h2>
          <p>{row.intake}</p>
          <dl className="core">{row.core.map((s,i) => <div key={i}><dt>{s.subject}</dt><dd>{s.min_level}</dd></div>)}</dl>
          {row.formula && <p><b>{label("Formula","計分方法")}</b>　{row.formula}</p>}
          {row.notes && row.notes !== "--" && <p>{row.notes}</p>}
          {weights && <p>{typeof weights === "string" ? weights : Object.entries(weights).map(([s,w]) => shortSubjectName(s) + " × " + w).join(" · ")}</p>}
          {row.city?.best_of_weights_2027.map((pool, i) => <p key={i}>Best {pool.count} of {pool.subjects.map(shortSubjectName).join(" / ")} × {pool.weight}</p>)}
          <details><summary>{label("JUPAS elective requirements and notes", "聯招選修科要求及備註")}</summary><p>{row.requirements}</p></details>
        </section>
        {row.statistics.Offer?.["2026"] && <section><h2>{label("2026 applications and offers","2026 年申請及取錄人數")}</h2>
          <table><thead><tr><th>{label("Band","組別")}</th>{["A","B","C","D","E",label("Total","總數")].map(k => <th key={k}>{k}</th>)}</tr></thead>
          <tbody>{["Application","Offer"].map(key => <tr key={key}><th>{key === "Application" ? label("Applicants","申請") : label("Offers","取錄")}</th>
            {["A","B","C","D","E","total"].map(k => <td key={k}>{row.statistics[key]["2026"][k]}</td>)}</tr>)}</tbody></table>
        </section>}
      </article>}
    </div>
    <footer>{label("Source snapshot","資料日期")} · {catalogue.fetched.slice(0,10)} · {label("Official source text appears in English.","官方資料以英文顯示。")}</footer>
  </main>;
}

createRoot(document.getElementById("root")!).render(<LangProvider><Preview/></LangProvider>);

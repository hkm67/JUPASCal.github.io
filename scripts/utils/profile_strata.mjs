// Each 20-profile block gives an exact 30/20/15/15/10/10 split. Interleaving
// keeps short runs useful and makes every prefix replayable with the same seed.
const schedule = [
  "random", "threshold", "high", "ties", "retake", "unusual",
  "random", "threshold", "random", "high", "ties", "random", "threshold",
  "retake", "unusual", "random", "high", "ties", "threshold", "random",
];

export function createStratifiedSampler(engine, pick, randomStudent) {
  const {
    CORE_SUBJECTS, CAT_A_SUBJECTS, M1_SUBJECT, M2_SUBJECT, CAT_B_SUBJECTS, APL_GRADES,
    CAT_C_SUBJECTS, categoryCLevelOptions,
  } = engine;
  const [chi, eng, math, csd] = CORE_SUBJECTS;
  const attempts = {};
  const core = (c, e, m) => ({ [chi]: c, [eng]: e, [math]: m, [csd]: "A" });
  const nearby = () => pick(["2", "3", "3", "4"]);
  const strong = () => pick(["5", "5*", "5**"]);
  const module = () => pick([M1_SUBJECT, M2_SUBJECT]);
  const elective = () => pick(["Physics", "Economics", "Geography", "History", "Information and Communication Technology"]);

  const regular = CAT_A_SUBJECTS.filter(s => !/^(Combined Science|Integrated Science)/.test(s));
  function nextSubject(taken) {
    return pick(regular.filter(s => !taken.includes(s) && !(s.startsWith("Technology and Living") &&
      taken.some(t => t.startsWith("Technology and Living")))));
  }

  function threshold(n) {
    // Vary one core, elective, or CSD around 3/3/2/A with two electives.
    const pass = () => pick(["3", "4", "5", "5*"]);
    const first = nextSubject([]);
    const grades = { ...core(pass(), pass(), pick(["2","3","4","5"])), [first]: pass(), [nextSubject([first])]: pass() };
    const subject = Object.keys(grades)[n % 6];
    grades[subject] = subject === csd ? pick(["U", "A"]) : subject === math ? pick(["1", "2", "3"]) : nearby();
    return grades;
  }

  function high(n) {
    const first = pick(["Biology", "Chemistry"]);
    const second = nextSubject([first]);
    const subjects = [chi, eng, math, first, second, nextSubject([first, second])];
    if (n % 3 === 0) {
      // JS4502 needs four 5** and 40 points over six subjects. Choose the
      // two 5* positions without replacement, so every such profile scores 40.
      const grades = Object.fromEntries(subjects.map(s => [s, "5**"]));
      for (let i = 0; i < 2; i++) {
        const subject = pick(subjects);
        grades[subject] = "5*";
        subjects.splice(subjects.indexOf(subject), 1);
      }
      return { ...grades, [csd]: "A" };
    }
    const grades = Object.fromEntries(subjects.map(s => [s, strong()]));
    if (n % 3 === 1) grades[module()] = strong();
    return { ...grades, [csd]: "A" };
  }

  function ties(n) {
    const grade = pick(["3", "4", "5", "5*", "5**"]);
    switch (n % 4) {
      case 0: // HKUST Level 2/3 sixth-subject boundary.
        return { ...core(strong(), strong(), strong()), Biology: strong(), Physics: strong(),
          [nextSubject(["Biology", "Physics"])]: n % 8 ? "3" : "2" };
      case 1: // Tied science slots with and without a business subject.
        return { ...core(nearby(), strong(), strong()), Biology: grade, Chemistry: grade, Physics: nearby(),
          ...(n % 8 === 1 ? { [pick(["Economics", "Business, Accounting and Financial Studies"])]: nearby() } : {}) };
      case 2: // PolyU: Level 4 × 5 and Level 2 × 10 tie at the cutoff.
        return { ...core(pick(["4","5","5*","5**"]), strong(), strong()),
          [pick(["History","Chinese History","Chinese Literature"])]: "4",
          [pick(["Music","Visual Arts","Ethics and Religious Studies"])]: "4",
          [pick(["Physics","Geography",M1_SUBJECT,M2_SUBJECT])]: "2" };
      default:
        return { ...core(strong(), grade, grade), [pick(["Biology", "Chemistry", "Physics"])]: grade,
          [pick(["Economics", "Geography", "Information and Communication Technology"])]: grade,
          "Technology and Living (Food Science and Technology)": nearby(), [module()]: strong() };
    }
  }

  return function sample(index) {
    const group = schedule[index % schedule.length];
    const n = attempts[group] ?? 0;
    attempts[group] = n + 1;
    let grades;
    let retaken = [];
    switch (group) {
      case "random": ({ grades, retaken } = randomStudent(n)); break;
      case "threshold": grades = threshold(n); break;
      case "high": grades = high(n); break;
      case "ties": grades = ties(n); break;
      case "retake":
        grades = { ...core(strong(), strong(), strong()), Biology: strong(), Chemistry: strong(), [elective()]: nearby() };
        retaken = [pick([chi, eng, math, "Chemistry"])];
        if (n % 2) retaken.push("Biology");
        break;
      case "unusual": {
        grades = { ...core(nearby(), strong(), nearby()), [elective()]: strong(), [module()]: strong() };
        if (engine.cycle === 2027 && n % 10 === 5) {
          // All four elective positions filled by two courses and two
          // languages. A renamed course is still the same result.
          grades = core(nearby(), strong(), nearby());
          const first = pick(CAT_B_SUBJECTS);
          const second = pick(CAT_B_SUBJECTS.filter(s => engine.courseIdentity(s) !== engine.courseIdentity(first)));
          for (const title of [first, second]) grades[title] = pick(APL_GRADES.filter(Boolean));
          for (let i = 0; i < 2; i++) {
            const language = pick(CAT_C_SUBJECTS.filter(s => !grades[s]));
            grades[language] = pick(categoryCLevelOptions(language));
          }
          break;
        }
        if (engine.cycle === 2027 && n % 10 === 6) {
          // An earlier sitting may combine two science disciplines and
          // take the remaining discipline as its own subject.
          const pair = pick(CAT_A_SUBJECTS.filter(s => s.startsWith("Combined Science:")));
          const third = ["Biology", "Chemistry", "Physics"].find(s => !pair.includes(s));
          grades = { [chi]: strong(), [eng]: strong(), [math]: nearby(),
            [engine.LS_SUBJECT]: nearby(), [pair]: strong(), [third]: nearby() };
          break;
        }
        // Mixed sittings. Distinguish never having taken CSD from U,
        // and try applicants who have both LS and a current pass.
        if (engine.cycle === 2027 && n % 4 !== 0) {
          grades[engine.LS_SUBJECT] = pick(engine.DSE_GRADES.slice(1));
          if (n % 4 === 1) delete grades[csd];
          if (n % 4 === 2) grades[csd] = "U";
        }
        const multiple = engine.cycle === 2027 && n % 5 === 4;
        const count = multiple ? 2 + n % 3 : Number(n % 3 !== 0);
        if (multiple && count === 4) {
          for (const s of Object.keys(grades)) if (regular.includes(s)) delete grades[s];
        }
        if (n % 3 !== 1 && count <= 2) grades[pick(CAT_B_SUBJECTS)] = pick(APL_GRADES.filter(Boolean));
        for (let i = 0; i < count; i++) {
          const language = pick(CAT_C_SUBJECTS.filter(s => !grades[s]));
          grades[language] = pick(categoryCLevelOptions(language));
        }
        break;
      }
    }
    return { group, grades, retaken };
  };
}

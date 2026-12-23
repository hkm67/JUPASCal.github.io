import type { Lang } from "./i18n";
import { translateSelectionText } from "./selection";

// Match the reviewed source text. If a requirement changes,
// show the new English wording until its translation has also been reviewed.
const NOTES_ZH = new Map<string, string>([
  // CityUHK
  ["CityUHK lists no interview requirement.", "香港城市大學未列明面試要求。"],
  ["Creative Media recommends a portfolio for Band A and B applicants. Other bands may also submit one.",
    "創意媒體學院建議將課程列為 Band A 或 Band B 的申請人提交作品集。其他組別的申請人亦可提交。"],
  ["Provide letters documenting 70 hours of animal work experience by mid-July. CityUHK SCOPE Animal Care graduates may apply for an exemption. Shortlisted applicants attend an English multiple mini interview.",
    "請於7月中旬或之前提交證明信，證明你有70小時與動物相關的工作經驗。香港城市大學專業進修學院（SCOPE）動物護理課程的畢業生可申請豁免。入圍者須參加以英語進行的多站式迷你面試（MMI）。"],

  // HKBU
  ["The Academy may require a portfolio, examination, interview or audition, individually or in combination.",
    "學院或會要求申請人提交作品集、參加考試、面試或試演，亦可能要求完成多於一項。"],
  ["Interview invitations may be offered to applicants with language skills beyond English and Chinese.",
    "除中、英文外，掌握其他語言的申請人或會獲邀面試。"],

  // PolyU
  ["Band A applicants are scheduled for assessment. Strong performance can earn bonus points. Outstanding academic results may waive the interview.",
    "院方會安排 Band A 申請人接受評核。表現優異者可獲加分，學業成績特別優異者或可獲豁免面試。"],
  ["Only Band A or B applicants with identical admission scores are invited.",
    "只有入學分數相同的 Band A 或 Band B 申請人才會獲邀。"],
  ["Selected Band A applicants must provide a portfolio and may face an aptitude test, an interview or both.",
    "獲選的 Band A 申請人須提交作品集，亦可能須參加能力傾向測試、面試或兩者。"],
  ["Only Band A applicants are considered. Shortlisted applicants will receive arrangements directly.",
    "只考慮 Band A 申請人。院方會直接通知入圍者有關安排。"],
  ["The earlier round is for Band A applicants taking Tourism and Hospitality Studies. Other qualified applicants may be interviewed after results.",
    "較早一輪面試供修讀文憑試「旅遊與款待」科的 Band A 申請人參加。其他合資格申請人或會獲安排於放榜後面試。"],
  ["Only Band A applicants are considered. Top HKDSE performers may be exempted from June portfolio submission and interviewed later.",
    "只考慮 Band A 申請人。文憑試成績特別優異者或可獲豁免於6月提交作品集，並獲安排稍後面試。"],
  ["The invitation may specify an interview, a test or both.", "院方可能邀請你參加面試、測試或兩者，詳情以邀請函為準。"],
  ["The published assessment is an aptitude test. The early session is for shortlisted non-academic admission candidates only.",
    "公布的評核形式為能力傾向測試。較早的場次只供非學術收生計劃的入圍者參加。"],

  // CUHK
  ["Fine Arts applicants may submit a personal statement in place of a creative portfolio.",
    "藝術課程的申請人可提交個人陳述代替創作作品集。"],
  ["Include school reports, a 250–300 word English statement and evidence of musical proficiency. Check the individual invitation for the submission deadline.",
    "請附上學校成績表、一篇250至300字的英文陳述及音樂水平證明。提交限期以個別邀請函為準。"],
  ["CUHK Business School limits interview invitations to Band A applicants. Applicants without an invitation can still be considered for admission. The 2027 interview dates are unconfirmed.",
    "香港中文大學商學院只會邀請 Band A 申請人面試。未獲邀者仍有機會獲考慮取錄。2027年的面試日期尚未確定。"],
  ["The programme describes its regular JUPAS schedule. Confirm the exact 2027 appointment in the invitation.",
    "課程公布的是聯招面試的慣常安排。2027年的實際面試日期及時間以邀請函為準。"],
  ["The department requires an interview and a skills test. JUPAS and the CUHK handbook describe physical and written tests as conditional. Check the departmental invitation for the final requirements.",
    "學系要求申請人參加面試及技能測試。聯招網站及中大手冊則指申請人或須參加體能測試或筆試，亦可能兩者都要參加。最終要求以學系的邀請函為準。"],
  ["Shortlisted applicants are required to attend. Performance is considered in selection.",
    "入圍者必須出席。甄選時會考慮其表現。"],
  ["The department confirms that JUPAS applicants will not be interviewed for 2027 entry.",
    "學系已確認，申請2027年入學的聯招生無須面試。"],
  ["May interviews are for selected Band A applicants. A separate session on 11 June is reserved for JUPAS sub-schemes.",
    "5月的面試供獲選的 Band A 申請人參加。6月11日另設專場，供透過聯招附屬計劃申請的人士參加。"],
  ["Selected Band A applicants receive individual invitations.", "獲選的 Band A 申請人會個別收到邀請。"],
  ["Only Band A applicants may be invited. The faculty plans to email invitations for the first round in February or March.",
    "只有 Band A 申請人才可能獲邀。學院計劃於2月或3月以電郵發出首輪面試邀請。"],
  ["Excellent interview performance can earn bonus points.", "面試表現優異者可獲加分。"],
  ["Band A applicants must generate the question by 2 May and submit drawings within one week, by 9 May at the latest. First-round interview shortlisting uses Band A choices as of 26 May.",
    "Band A 申請人須於5月2日或之前在系統取得試題，並於一星期內提交畫作，最遲須於5月9日提交。首輪面試會按申請人截至5月26日的 Band A 志願甄選。"],
  ["Band A applicants receive invitations. The department requires an interview for admission.",
    "Band A 申請人會獲邀面試。學系規定申請人須參加面試方可獲取錄。"],

  // HKUST
  ["HKUST may invite selected Band A applicants to business activities in May or June 2027. Interviews are optional. A final Band A choice can earn bonus points for participation, outstanding OEA or a strong personal statement. This estimate excludes the bonus.",
    "科大商學院或會邀請獲選的 Band A 申請人參加2027年5月或6月的交流活動。面試並非必須。最終列入 Band A 的課程可因參與活動、其他經歷及成就（OEA）或個人自述表現出色而獲加分。本估算不包括這些額外分數。"],
  ["Interview performance counts towards the final admission score. This estimate covers academic results only.",
    "面試表現會計入最終入學分數。本估算只包括學業成績。"],
  ["Selected Band A applicants may also be invited to engagement activities in early July.",
    "獲選的 Band A 申請人亦可能獲邀參加7月初的交流活動。"],
  ["Submit the Design and Technology Project experience document and attend the interview and team-based design challenge.",
    "請提交「設計與科技專題研習」（Design and Technology Project）的經驗證明文件，並參加面試及團隊設計挑戰。"],
  ["Upload the mandatory programme proposal by 26 May 2027. Applicants newly adding the programme on 14–16 July have a separate submission window on those dates.",
    "申請人必須於2027年5月26日或之前上載課程計劃書。如於7月14至16日新增此課程為志願，則可於該三天內另行提交。"],

  // HKU
  ["HKU interviews all non-school candidates and those eligible for flexible admission.",
    "香港大學會安排所有非在校申請人及符合彈性收生資格的申請人參加面試。"],
  ["Candidates normally attend only one of the two sessions.", "申請人通常只須出席兩場面試中的一場。"],
  ["JUPAS requires a take-home Creative Design Response. HKU discusses creative samples separately. Watch for the faculty email if you add this choice during any mid-year modification.",
    "聯招網站列明申請人須在家完成創意設計練習（Creative Design Response）。港大另有說明提交創作樣本的安排。如在年中任何一次修改課程選擇時新增此志願，請留意學院發出的電郵。"],
  ["HKU may interview applicants with more than one sitting or English Language at Level 3 and review them individually.",
    "香港大學或會邀請曾多次應考文憑試或英國語文科取得第3級的申請人面試，並作個別審議。"],
  ["HKU recommends an English personal statement on your interest in language and education, with supporting documents in OEA or SLP.",
    "香港大學建議申請人以英文撰寫個人陳述，說明對語文及教育的興趣，並在「其他經歷及成就」（OEA）或「學生學習概覽」（SLP）中附上證明文件。"],
  ["No regular interview session is listed in the published table.", "已公布的時間表未列出恆常面試場次。"],
  ["HKU encourages shortlisted applicants to attend before results. Outstanding interview performance may receive priority.",
    "香港大學鼓勵入圍者在放榜前參加面試。面試表現優異者或獲優先考慮。"],
  ["The university has not yet announced the interview schedule.", "大學尚未公布面試時間表。"],
  ["HKU gives one interview window from mid-June to late July. The individual date depends on the invitation.",
    "香港大學公布的面試期為6月中旬至7月下旬，個別面試日期以邀請函為準。"],

  // EdUHK
  ["Music at Level 4 or above exempts you from the audition. Bring your original identity card and music certificates and submit the applicant form.",
    "文憑試音樂科取得第4級或以上可獲豁免試演。請攜帶身份證正本及音樂證書，並提交申請人表格。"],
  ["Visual Arts at Level 4 or above exempts you from the practical test. The portfolio interview is a separate step.",
    "文憑試視覺藝術科取得第4級或以上可獲豁免術科測試。作品集面試屬另一項甄選程序。"],
  ["Submit the personal particulars form and supporting documents before the interview. The fitness assessment includes swimming.",
    "請於面試前提交個人資料表及證明文件。體能評核包括游泳。"],

  // HKMU and SSSDP
  ["HKMU lists no interview requirement.", "香港都會大學未列明面試要求。"],
  ["The interview is compulsory for selected applicants. Check the invitation for the exact format and date.",
    "獲選的申請人必須參加面試。確實形式及日期以邀請函為準。"],
  ["HKMU lists a 45-minute face-to-face interview. Its calculator says one hour. Confirm the time and duration in your invitation.",
    "香港都會大學列出的實體面試為時45分鐘，收生計分器則列為1小時。請查閱邀請函，確認面試何時開始及需時多久。"],
  ["The college plans to send interview details in June 2027. That is the notification month.",
    "學院計劃於2027年6月通知申請人面試詳情。6月是發出通知的月份，實際面試日期請參閱通知。"],
  ["Tung Wah College may still consider applicants who do not receive an invitation.",
    "東華學院仍可能考慮取錄未獲邀面試的申請人。"],
  ["Priority for invitations is given to selected Band A applicants.", "獲選的 Band A 申請人會獲優先邀請。"],
  ["HKMU lists a face-to-face group interview and a written test. Its 2027 calculator mentions only the interview. Prepare for both and check your invitation for the final arrangements.",
    "香港都會大學列出實體小組面試及筆試，2027年收生計分器則只提及面試。請同時準備面試及筆試，並以邀請函所列的最終安排為準。"],
  ["Shue Yan generally does not require an interview but may invite individual applicants. No programme-specific schedule is confirmed.",
    "香港樹仁大學一般不要求面試，但可能邀請個別申請人參加。此課程的面試時間表尚未確定。"],
]);

export function localizeSelectionNote(text: string, lang: Lang): string {
  return lang === "zh" ? NOTES_ZH.get(text) ?? text : text;
}

// Additional phrases missing from the shared interview dictionary. Each
// schedule window is translated once, including when it appears in a pair.
const DETAILS_ZH = new Map<string, string>([
  // CityUHK
  ["Early/Mid-June 2027", "2027年6月上旬或中旬"],
  ["Interview video", "面試短片"],
  ["Tentative: Mid-June 2027", "暫定於2027年6月中旬"],
  ["Group interview", "小組面試"],
  ["Mid-June 2027", "2027年6月中旬"],
  ["Interview", "面試"],
  ["27-28 May 2027", "2027年5月27至28日"],
  ["early-June 2027", "2027年6月上旬"],
  ["June/July 2027", "2027年6月或7月"],
  ["July 2027", "2027年7月"],
  ["20–29 May 2027", "2027年5月20至29日"],
  ["Early to mid-July 2027", "2027年7月上旬至中旬"],
  ["Late July to early August 2027", "2027年7月下旬至8月初"],
  ["June 2027", "2027年6月"],
  ["Individual interview", "個人面試"],
  ["Early to Mid-May 2027", "2027年5月上旬至中旬"],
  ["Group and/or individual interviews", "小組面試、個人面試或兩者"],
  ["Early July 2027", "2027年7月初"],
  ["Group interview (40 minutes)", "小組面試（40分鐘）"],
  ["Mid-July 2027", "2027年7月中旬"],
  ["22-25 July 2027", "2027年7月22至25日"],
  ["Multiple mini interview", "多站式迷你面試（MMI）"],
  ["Online situational judgement test", "網上情境判斷測試"],
  ["Complete Casper before the interview.", "須於面試前完成 Casper 測試。"],

  // HKBU
  ["May 2027", "2027年5月"],
  ["End of July 2027", "2027年7月底"],
  ["As specified by the Academy", "按學院指示"],
  ["May - June 2027", "2027年5月至6月"],
  ["Prepare a digital portfolio for submission before the interview or presentation to the panel.",
    "請準備電子作品集，以便在面試前提交或向面試小組展示。"],
  ["Submit a discipline-related portfolio as instructed.", "請按指示提交與申請學科相關的作品集。"],
  ["For shortlisted applicants", "供入圍者參加"],
  ["Prepare a digital portfolio and a letter of intent under 200 words.", "請準備電子作品集及一封少於200字的意向書。"],
  ["For assessment", "作評核之用"],
  ["Required for admission", "入學必須符合的要求"],

  // PolyU
  ["Group interviews or individual interviews", "小組或個人面試"],
  ["Group/ individual interview", "小組或個人面試"],
  ["Individual / Group interview", "個人或小組面試"],
  ["Face-to-face individual and/or small group interviews will be held.", "將安排實體個人面試、小組面試或兩者。"],
  ["Face-to-face or online interview", "實體或網上面試"],
  ["Group interviews or individual interviews/ assessments at PolyU.", "在理大進行小組或個人面試／評核"],
  ["Group interview (face-to-face)", "實體小組面試"],
  ["January–June 2027 for selected Band A applicants", "2027年1月至6月，供獲選的 Band A 申請人參加"],
  ["Group/Individual discussion", "小組或個人討論"],
  ["Individual or group interview", "個人或小組面試"],
  ["Group interview (face-to-face or online)", "小組面試（實體或網上）"],
  ["One round of admission interviews will be scheduled for all Band A applicants who take “Tourism and Hospitality Studies” subject in the HKDSE before the announcement of the HKDSE results. Another round of admission interviews will be held for other qualified applicants will be scheduled after the announcement of the HKDSE results.",
    "所有修讀文憑試「旅遊與款待」科的 Band A 申請人均會獲安排於放榜前面試。其他合資格申請人則會獲安排參加放榜後的另一輪面試。"],
  ["Individual interview at PolyU / via online conferencing tool", "在理大或透過網上會議平台進行個人面試"],
  ["Individual or group interview (face-to-face or online)", "個人或小組面試（實體或網上）"],
  ["Portfolio submission (MUST) and interview with portfolio presentation",
    "必須提交作品集，並於面試時介紹作品集"],
  ["Mid-June 2027 unless exempt", "2027年6月中旬（獲豁免者除外）"],
  ["Interview and/or test", "面試、測試或兩者"],
  ["After the announcement of HKDSE results. Students shortlisted for the non-academic admission scheme will be invited for an aptitude test prior to the announcement of HKDSE results.",
    "文憑試放榜後舉行。非學術收生計劃的入圍者會獲邀於放榜前參加能力傾向測試。"],
  ["Aptitude Test", "能力傾向測試"],

  // CUHK
  ["For eligible Band A applicants", "供合資格的 Band A 申請人參加"],
  ["A PDF portfolio or personal statement", "PDF 格式的作品集或個人陳述"],
  ["After the release of HKDSE results for shortlisted Band A applicants", "入圍的 Band A 申請人於文憑試放榜後參加"],
  ["Group interview in English", "英語小組面試"],
  ["Submit an audition video of up to five minutes and supporting documents.",
    "請提交不超過5分鐘的試演短片及證明文件。"],
  ["8 May 2027 for shortlisted applicants", "2027年5月8日，供入圍者參加"],
  ["25–27 May 2027 for shortlisted JUPAS applicants", "2027年5月25至27日，供入圍的聯招申請人參加"],
  ["In person", "親身出席"],
  ["Band A applicants may be invited. Check the 2027 schedule when available.",
    "Band A 申請人或獲邀面試，請留意稍後公布的2027年時間表。"],
  ["Group interview for shortlisted HKDSE applicants", "為入圍的文憑試考生舉行小組面試"],
  ["June for Band A applicants", "6月，供 Band A 申請人參加"],
  ["Joint Business School and Law panel for selected applicants", "由商學院及法律學院組成面試小組，為獲選的申請人進行面試"],
  ["Before and after results on a selective basis", "放榜前後均會邀請部分申請人參加"],
  ["Departmental interview", "學系面試"],
  ["Skills proficiency test", "技能測試"],
  ["If requested", "如有要求"],
  ["Late July 2027, tentative", "暫定於2027年7月下旬"],
  ["After the release of HKDSE results", "文憑試放榜後"],
  ["Shortlisted applicants may be invited.", "入圍者或獲邀參加。"],
  ["On a selective basis", "按甄選結果邀請部分申請人參加"],
  ["Mid to late May, tentative, for shortlisted Band A applicants", "暫定於5月中下旬，供入圍的 Band A 申請人參加"],
  ["14, 21 or 28 May 2027", "2027年5月14日、21日或28日"],
  ["27 July 2027", "2027年7月27日"],
  ["Individual panel interview in English", "由面試小組以英語進行個人面試"],
  ["14, 21 or 28 May and 27 July 2027", "2027年5月14日、21日或28日，以及7月27日"],
  ["14–17 June 2027", "2027年6月14至17日"],
  ["26 July 2027", "2027年7月26日"],
  ["14–17 June and 26 July 2027", "2027年6月14至17日及7月26日"],
  ["Late June 2027", "2027年6月下旬"],
  ["Late June and late July to early August 2027", "2027年6月下旬，以及7月下旬至8月初"],
  ["After the release of HKDSE results for Band A applicants", "文憑試放榜後，供 Band A 申請人參加"],
  ["May, tentative", "暫定於5月"],
  ["After results", "放榜後"],
  ["Before and after results for selected Band A applicants", "放榜前後均會邀請部分 Band A 申請人參加"],
  ["Before the release of HKDSE results", "文憑試放榜前"],
  ["Before the release of HKDSE results for Band A applicants", "文憑試放榜前，供 Band A 申請人參加"],
  ["Before the release of HKDSE results for selected Band A applicants", "文憑試放榜前，供獲選的 Band A 申請人參加"],
  ["Selective for JUPAS special schemes and non-school applicants", "選邀部分透過聯招特別計劃申請的人士及非在校申請人參加"],
  ["Late May or early June 2027", "2027年5月下旬或6月初"],
  ["July 2027 after results, if arranged", "如有安排，將於2027年7月放榜後舉行"],
  ["Late May or early June, with a possible further round after results", "5月下旬或6月初，放榜後或會加開一輪"],
  ["Submit a design portfolio by 9 May 2027.", "請於2027年5月9日或之前提交設計作品集。"],
  ["Band A drawing test due by 9 May 2027", "Band A 申請人須於2027年5月9日或之前提交繪畫測試作品"],
  ["Late July 2027 after results", "2027年7月下旬（放榜後）"],

  // HKUST
  ["Compulsory interview. Dates pending.", "必須參加面試，日期待定。"],
  ["Final interviews in late July 2027", "最後一輪面試於2027年7月下旬舉行"],
  ["May–July 2027 for selected Band A applicants", "2027年5月至7月，供獲選的 Band A 申請人參加"],
  ["Mandatory interview and team-based design challenge", "必須參加面試及團隊設計挑戰"],
  ["Compulsory interview for shortlisted applicants. Dates pending.", "入圍者必須參加面試，日期待定。"],
  ["May or July 2027 for selected Band A applicants", "2027年5月或7月，供獲選的 Band A 申請人參加"],

  // HKU
  ["Submit creative work as a PDF of up to five portrait A4 pages.", "請以 PDF 格式提交創作，篇幅上限為5頁直向 A4 紙。"],
  ["Submit the Creative Design Response online as instructed by HKU.", "請按港大指示在網上提交創意設計練習（Creative Design Response）。"],
  ["A separate creative portfolio is encouraged.", "鼓勵另行提交創作作品集。"],
  ["Mid-late July", "7月中下旬"],
  ["July 19 - 23", "7月19至23日"],
  ["January / June", "1月或6月"],
  ["Submit at least one example of creative work digitally to the Faculty.",
    "請以電子方式向學院提交至少一份創作樣本。"],
  ["June 7 - 8 / June 10 - 11", "6月7至8日或6月10至11日"],
  ["July 21 - 22", "7月21至22日"],
  ["June 14 - 16", "6月14至16日"],
  ["June 7 - 11 / June 14 - 18 / June 21 - 25", "6月7至11日、14至18日或21至25日"],
  ["July 21", "7月21日"],
  ["June 17 - 18", "6月17至18日"],
  ["June 18", "6月18日"],
  ["July 23", "7月23日"],
  ["January / June / Early-July", "1月、6月或7月初"],
  ["Mid-June - Late-July", "6月中旬至7月下旬"],
  ["January / February / June / Early-July", "1月、2月、6月或7月初"],
  ["June 17", "6月17日"],

  // EdUHK
  ["Feb 2027; Mid June 2027", "2027年2月及6月中旬"],
  ["Mid-Late July 2027", "2027年7月中下旬"],
  ["At the interview unless exempt", "面試時進行（獲豁免者除外）"],
  ["Upload your artwork before the interview and present up to three works.",
    "請於面試前上載作品，並於面試時介紹最多3件作品。"],
  ["At the interview", "面試時進行"],
  ["Fitness and aquatic tests", "體能及水上測試"],
  ["Mid June 2027", "2027年6月中旬"],

  // HKMU and SSSDP
  ["Face-to-face group interview", "實體小組面試"],
  ["Before or after the release of HKDSE results", "文憑試放榜前或放榜後"],
  ["Selected applicants may be invited.", "獲選的申請人或獲邀參加。"],
  ["If selected", "如獲選"],
  ["Selected applicants, normally June–July", "一般於6月至7月舉行，供獲選的申請人參加"],
  ["On a case-by-case basis", "按個別情況安排"],
  ["Selected applicants, normally May–July", "一般於5月至7月舉行，供獲選的申請人參加"],
  ["Prepare relevant art and design work if invited.", "如獲邀，請準備相關的藝術及設計作品。"],
  ["If shortlisted, check the invitation for written test details.", "如獲選，請查閱邀請函了解筆試詳情。"],
  ["Applicants may be invited to an admission interview.", "申請人或獲邀參加入學面試。"],
  ["Bring original work if requested for interview.", "如面試通知有此要求，請攜帶原創作品。"],
]);

// Equivalent spellings in different university tables.
const VARIANTS = new Map<string, string>([
  ["June / July", "June/July"],
  ["After the announcement of HKDSE results, if necessary.", "After the announcement of HKDSE results, if necessary"],
  ["Group / individual interview", "Group/ individual interview"],
  ["Group Interview", "Group interview"],
]);

function detailZh(text: string): string {
  const key = VARIANTS.get(text) ?? text;
  return DETAILS_ZH.get(key) ?? translateSelectionText(key, "zh");
}

export function localizeSelectionText(text: string | null | undefined, lang: Lang): string {
  if (!text || lang !== "zh") return translateSelectionText(text, lang);
  if (!text.endsWith(" results)")) return detailZh(text);

  // The 2027 collector appends the phase to each window in the combined
  // "when" field. Leave the entire notice intact if a window is unfamiliar.
  const windows: string[] = [];
  for (const part of text.split(" · ")) {
    const match = /^(.+) \((before|after) results\)$/.exec(part);
    if (!match) return text;
    const date = detailZh(match[1]);
    if (date === match[1]) return text;
    windows.push(`${date}（${match[2] === "before" ? "放榜前" : "放榜後"}）`);
  }
  return windows.join(" · ");
}

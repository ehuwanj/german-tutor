import fs from 'node:fs';
import path from 'node:path';

const L = (key, text, patterns, success) => ({
  key,
  text,
  success,
  matcher: { kind: 'lexical_any', patterns },
});
const S = (key, text, description, success) => ({
  key,
  text,
  success,
  matcher: { kind: 'semantic', description },
});

const domains = {
  daily_life: { skill: 'domain.daily_life', zh: '日常生活' },
  housing: { skill: 'domain.housing', zh: '住房' },
  healthcare: { skill: 'domain.healthcare', zh: '医疗健康' },
  administration: { skill: 'domain.administration', zh: '政府与行政' },
  workplace: { skill: 'domain.workplace', zh: '职场' },
  career: { skill: 'domain.career', zh: '求职与职业发展' },
  social_life: { skill: 'domain.social_life', zh: '社交生活' },
  family_children: { skill: 'domain.family_children', zh: '家庭与儿童' },
};

const scenarios = [
  {
    key: 'daily_life.small_talk_strangers', domain: 'daily_life',
    en: 'Making Small Talk with Strangers', de: 'Small Talk mit Fremden', zh: '和陌生人寒暄', minutes: 6,
    learner: 'Person waiting beside a stranger in an everyday public setting', tutor: 'Friendly stranger open to a brief conversation',
    setting: 'A bus stop, queue, or shared waiting area in Germany.', opening: 'Ganz schön voll heute, oder?',
    skills: ['communication.keep_conversation', 'communication.ask_clarification'],
    tasks: [
      S('open_naturally', '自然回应并开启寒暄', 'Learner responds naturally and adds a relevant comment rather than only saying yes or no.', 'Learner opens the exchange naturally'),
      L('ask_followup', '提出一个合适的后续问题', ['und sie', 'wie finden sie', 'sind sie auch', 'kommen sie oft', 'was meinen sie'], 'Learner asks a contextual follow-up question'),
      S('close_politely', '在合适的时候礼貌结束对话', 'Learner closes the brief conversation politely and naturally when the situation changes.', 'Learner closes the exchange politely'),
    ], hard: 'the stranger gives short answers at first and changes the topic once',
  },
  {
    key: 'daily_life.appointment_by_phone', domain: 'daily_life',
    en: 'Making an Appointment by Phone', de: 'Einen Termin telefonisch vereinbaren', zh: '电话预约', minutes: 7,
    learner: 'Caller arranging a fictional service appointment', tutor: 'Receptionist checking availability',
    setting: 'A phone call to a local service provider in Germany.', opening: 'Guten Tag, Servicezentrum König. Was kann ich für Sie tun?',
    skills: ['communication.polite_request', 'communication.confirm_details'],
    tasks: [
      L('state_purpose', '说明来电目的并提出预约请求', ['termin vereinbaren', 'einen termin', 'möchte gern', 'brauche einen termin'], 'Learner requests an appointment'),
      S('negotiate_slot', '讨论并选择合适的日期和时间', 'Learner responds to availability, rejects an unsuitable slot if needed, and agrees a workable time.', 'Learner negotiates a suitable slot'),
      L('confirm_slot', '结束前确认日期、时间和地点', ['richtig verstanden', 'also am', 'dann bis', 'noch einmal bestätigen'], 'Learner confirms the appointment details'),
    ], hard: 'the first two options are unsuitable and one time is initially misunderstood',
  },
  {
    key: 'daily_life.ordering_food', domain: 'daily_life',
    en: 'Ordering at a Café or Restaurant', de: 'Im Café oder Restaurant bestellen', zh: '在咖啡馆或餐厅点餐', minutes: 7,
    learner: 'Guest ordering a meal and drink', tutor: 'Server taking the order and answering questions',
    setting: 'A café or casual restaurant in Germany.', opening: 'Guten Tag. Haben Sie schon gewählt?',
    skills: ['communication.polite_request', 'communication.ask_clarification'],
    tasks: [
      S('ask_menu_question', '询问一道菜、配料或份量', 'Learner asks a specific question needed to choose an item.', 'Learner asks a useful menu question'),
      L('place_order', '清楚而礼貌地点餐和饮料', ['ich hätte gern', 'ich nehme', 'für mich bitte', 'möchte ich'], 'Learner orders food and a drink'),
      S('handle_followup', '回应配菜、熟度或替换选项并确认订单', 'Learner handles at least one follow-up choice and confirms the resulting order.', 'Learner handles a follow-up choice'),
    ], hard: 'one item is unavailable and the learner must choose between two alternatives',
  },
  {
    key: 'daily_life.shop_help', domain: 'daily_life',
    en: 'Asking for Help in a Shop or Supermarket', de: 'Im Geschäft um Hilfe bitten', zh: '在商店或超市寻求帮助', minutes: 6,
    learner: 'Customer looking for a specific product with requirements', tutor: 'Shop employee helping compare products',
    setting: 'A supermarket or household shop in Germany.', opening: 'Guten Tag. Kann ich Ihnen helfen?',
    skills: ['communication.polite_request', 'communication.describe_problem', 'communication.compare_options'],
    tasks: [
      S('describe_need', '说明要找的商品及关键要求', 'Learner describes the product and at least one requirement such as size, use, price, or ingredient.', 'Learner describes the need specifically'),
      L('ask_location', '询问商品在哪里或是否有货', ['wo finde ich', 'haben sie', 'gibt es', 'welche abteilung'], 'Learner asks where or whether the product is available'),
      S('compare_choice', '比较建议并选择一个商品或下一步', 'Learner asks about or compares the offered options and makes a clear choice.', 'Learner evaluates the offered options'),
    ], hard: 'the requested product is unavailable and the employee suggests two imperfect substitutes',
  },
  {
    key: 'daily_life.parcel_problem', domain: 'daily_life',
    en: 'Handling a Parcel or Delivery Problem', de: 'Ein Paket- oder Lieferproblem klären', zh: '处理包裹或配送问题', minutes: 8,
    learner: 'Customer resolving a fictional delivery problem without real tracking data', tutor: 'Parcel-service employee checking delivery information',
    setting: 'A parcel shop or delivery-service call using fictional details.', opening: 'Guten Tag. Was ist mit Ihrer Sendung passiert?',
    skills: ['communication.describe_problem', 'communication.ask_clarification', 'communication.confirm_details'],
    tasks: [
      S('explain_delivery_problem', '说明物流状态与实际情况的矛盾', 'Learner clearly explains the fictional delivery status and what actually happened.', 'Learner explains the delivery problem'),
      L('ask_location', '有针对性地询问包裹位置', ['wo', 'nachbar', 'filiale', 'abholstation', 'zugestellt', 'abgegeben'], 'Learner asks targeted location questions'),
      S('confirm_resolution', '确认查询、领取或重新配送的下一步', 'Learner agrees and restates a concrete next action and timing.', 'Learner confirms the resolution'),
    ], hard: 'the delivery note is ambiguous and the learner must distinguish two possible locations',
  },
  {
    key: 'housing.viewing_apartment', domain: 'housing',
    en: 'Viewing an Apartment', de: 'Eine Wohnung besichtigen', zh: '看房', minutes: 8,
    learner: 'Prospective tenant viewing a fictional apartment', tutor: 'Landlord or agent showing the apartment',
    setting: 'An apartment viewing in Germany with fictional details.', opening: 'Willkommen. Möchten Sie zuerst die Wohnung ansehen?',
    skills: ['communication.ask_clarification', 'communication.express_interest', 'communication.compare_options'],
    tasks: [
      L('ask_costs', '询问租金及附加费用', ['warmmiete', 'kaltmiete', 'nebenkosten', 'wie hoch ist die miete'], 'Learner asks about rent and costs'),
      S('ask_practical_details', '询问至少两个实际居住问题', 'Learner asks about at least two practical details such as availability, storage, transport, appliances, or house rules.', 'Learner investigates practical details'),
      L('express_interest', '表达是否感兴趣并询问申请步骤', ['interessiere mich', 'gefällt mir', 'bewerben', 'nächste schritt', 'unterlagen'], 'Learner states interest and asks what happens next'),
    ], hard: 'one cost is unclear and another viewer creates time pressure',
  },
  {
    key: 'housing.talking_to_landlord', domain: 'housing',
    en: 'Talking to a Landlord', de: 'Mit dem Vermieter sprechen', zh: '与房东沟通', minutes: 8,
    learner: 'Tenant raising a fictional housing concern', tutor: 'Landlord discussing the concern and responsibilities',
    setting: 'A scheduled conversation between tenant and landlord.', opening: 'Guten Tag. Sie wollten etwas mit mir besprechen?',
    skills: ['communication.describe_problem', 'communication.negotiate_solution', 'communication.polite_request'],
    tasks: [
      S('raise_concern', '清楚说明住房方面的问题及其影响', 'Learner explains a specific fictional housing concern and its practical impact.', 'Learner raises the concern clearly'),
      S('respond_to_position', '回应房东的解释或不同看法', 'Learner responds appropriately to the landlord position, asking for clarification or respectfully challenging it.', 'Learner responds to the landlord position'),
      L('agree_action', '协商并确认下一步行动', ['vereinbaren', 'könnten sie', 'bis wann', 'nächste schritt', 'also machen wir'], 'Learner agrees a concrete action'),
    ], hard: 'the landlord initially sees the issue as the tenant responsibility',
  },
  {
    key: 'housing.report_repair', domain: 'housing',
    en: 'Reporting a Repair or Maintenance Issue', de: 'Einen Reparatur- oder Wartungsfall melden', zh: '报告维修或维护问题', minutes: 7,
    learner: 'Tenant reporting a fictional defect', tutor: 'Landlord or maintenance coordinator arranging repair',
    setting: 'A phone call about a defect in a rented apartment.', opening: 'Hausservice Weber, guten Tag. Was ist kaputt?',
    skills: ['communication.describe_problem', 'communication.explain_timeline', 'communication.confirm_details'],
    tasks: [
      S('describe_defect', '描述故障、发生位置和严重程度', 'Learner describes what is broken, where it is, and how it affects use of the apartment.', 'Learner describes the defect precisely'),
      L('give_timeline', '说明故障从何时开始以及已经尝试过什么', ['seit', 'gestern', 'tagen', 'schon versucht', 'angefangen'], 'Learner gives a timeline'),
      S('arrange_access', '商定维修时间并确认进入房屋的安排', 'Learner agrees a repair window and confirms how access to the apartment will work.', 'Learner arranges repair access'),
    ], hard: 'the first repair window is unsuitable and the urgency must be justified',
  },
  {
    key: 'housing.property_management', domain: 'housing',
    en: 'Communicating with Property Management', de: 'Mit der Hausverwaltung kommunizieren', zh: '与物业管理公司沟通', minutes: 8,
    learner: 'Resident contacting property management about a shared-building issue', tutor: 'Property manager checking responsibility and procedure',
    setting: 'A call with a German Hausverwaltung about a fictional communal issue.', opening: 'Hausverwaltung Nord, guten Tag. Worum geht es?',
    skills: ['communication.describe_problem', 'communication.ask_clarification', 'communication.confirm_details'],
    tasks: [
      S('identify_communal_issue', '说明公共区域的问题以及影响到谁', 'Learner explains a shared-building issue and its impact without giving real resident data.', 'Learner explains the communal issue'),
      L('clarify_responsibility', '询问由谁负责以及需要走什么流程', ['wer ist zuständig', 'zuständig', 'muss ich', 'formular', 'melden'], 'Learner clarifies responsibility and procedure'),
      S('confirm_case', '确认工单、联系人或预计处理时间', 'Learner confirms how the case is recorded, who will respond, or when an update is expected.', 'Learner confirms case handling'),
    ], hard: 'the manager redirects responsibility once and uses one administrative term requiring clarification',
  },
  {
    key: 'housing.rent_and_utilities', domain: 'housing',
    en: 'Discussing Rent, Utilities, and Additional Costs', de: 'Miete, Nebenkosten und Abrechnung besprechen', zh: '讨论房租、水电和附加费用', minutes: 9,
    learner: 'Tenant asking about a fictional utility statement', tutor: 'Landlord explaining charges and payment options',
    setting: 'A conversation about a fictional annual utility statement.', opening: 'Guten Tag. Sie haben eine Frage zur Nebenkostenabrechnung?',
    skills: ['communication.ask_clarification', 'communication.compare_options', 'communication.negotiate_solution'],
    tasks: [
      L('identify_charge', '指出不明白或有疑问的费用项目', ['abrechnung', 'position', 'kosten', 'nachzahlung', 'verbrauch'], 'Learner identifies the disputed charge'),
      S('request_explanation', '要求解释费用如何计算并核对信息', 'Learner asks how at least one charge was calculated and checks their understanding.', 'Learner obtains an explanation'),
      S('agree_payment_or_review', '商定查看凭证、纠正账单或付款的下一步', 'Learner agrees a concrete review, correction, or payment next step.', 'Learner agrees a next step'),
    ], hard: 'two charges use different allocation methods and the learner must compare them',
  },
  {
    key: 'healthcare.doctor_appointment', domain: 'healthcare',
    en: 'Making a Doctor’s Appointment', de: 'Einen Arzttermin vereinbaren', zh: '预约医生', minutes: 7,
    learner: 'Patient arranging a fictional appointment', tutor: 'Medical receptionist triaging availability without diagnosing',
    setting: 'A phone call to a medical practice using invented information.', opening: 'Praxis am Markt, guten Tag. Wie kann ich Ihnen helfen?',
    skills: ['communication.polite_request', 'communication.describe_problem', 'communication.confirm_details'],
    tasks: [
      L('request_appointment', '说明需要预约并简要说明就诊原因', ['termin', 'möchte kommen', 'brauche', 'beschwerden'], 'Learner requests an appointment'),
      S('answer_urgency', '回答症状持续时间和紧急程度的基本问题', 'Learner gives only fictional, non-identifying information about duration and urgency.', 'Learner answers basic triage questions'),
      L('confirm_appointment', '确认日期、时间和需要携带的材料', ['richtig verstanden', 'also am', 'mitbringen', 'versichertenkarte'], 'Learner confirms appointment details'),
    ], hard: 'no same-day slot is available and the receptionist offers an alternative service',
  },
  {
    key: 'healthcare.describe_symptoms', domain: 'healthcare',
    en: 'Describing Symptoms to a Doctor', de: 'Beschwerden beim Arzt beschreiben', zh: '向医生描述症状', minutes: 8,
    learner: 'Patient describing invented symptoms', tutor: 'General practitioner asking focused questions',
    setting: 'A fictional consultation; no real health or identifying information is used.', opening: 'Guten Tag. Was führt Sie heute zu mir?',
    skills: ['communication.describe_problem', 'communication.explain_timeline', 'fluency.longer_answer'],
    tasks: [
      S('describe_symptoms', '说明哪里不舒服以及症状的特点', 'Learner describes at least one fictional symptom, its location, and character.', 'Learner describes symptoms clearly'),
      L('give_course', '说明症状何时开始以及如何变化', ['seit', 'angefangen', 'schlimmer', 'besser', 'manchmal', 'ständig'], 'Learner explains the course over time'),
      S('explain_impact', '说明症状对日常活动的影响', 'Learner explains how the fictional symptom affects one everyday activity.', 'Learner explains practical impact'),
    ], hard: 'the doctor asks for comparisons of severity and a precise sequence of events',
  },
  {
    key: 'healthcare.understand_advice', domain: 'healthcare',
    en: 'Understanding a Doctor’s Questions and Advice', de: 'Fragen und ärztliche Hinweise verstehen', zh: '理解医生的问题和建议', minutes: 8,
    learner: 'Patient checking understanding of fictional medical advice', tutor: 'Doctor asking questions and giving low-risk fictional advice',
    setting: 'The closing part of a fictional medical consultation.', opening: 'Ich möchte Ihnen noch ein paar Fragen stellen und dann besprechen wir, was Sie tun können.',
    skills: ['communication.ask_clarification', 'communication.confirm_details'],
    tasks: [
      S('answer_questions', '完整回答医生关于经过和影响的追问', 'Learner answers at least two connected follow-up questions with fictional details.', 'Learner answers follow-up questions'),
      L('request_clarification', '对不理解的词语或建议请求解释', ['was bedeutet', 'noch einmal', 'nicht verstanden', 'anders erklären', 'wie meinen sie'], 'Learner requests clarification'),
      S('teach_back_advice', '用自己的话复述建议并确认何时需要再次联系', 'Learner summarizes the advice in their own words and confirms the follow-up condition.', 'Learner confirms understanding through teach-back'),
    ], hard: 'the advice has two steps and one condition that must be distinguished',
  },
  {
    key: 'healthcare.pharmacy_medicine', domain: 'healthcare',
    en: 'Buying Medicine at a Pharmacy', de: 'Medikamente in der Apotheke kaufen', zh: '在药店买药', minutes: 7,
    learner: 'Customer asking about a fictional minor complaint', tutor: 'Pharmacist asking safety questions and explaining use',
    setting: 'A pharmacy conversation using invented health details.', opening: 'Guten Tag. Was kann ich für Sie tun?',
    skills: ['communication.describe_problem', 'communication.ask_clarification', 'communication.compare_options'],
    tasks: [
      S('state_need', '说明需要什么以及虚构的不适情况', 'Learner states the type of help needed and briefly describes a fictional minor complaint.', 'Learner explains the need'),
      S('answer_safety_questions', '回应药剂师关于使用者和其他药物的基本问题', 'Learner answers fictional safety questions without disclosing real health data.', 'Learner answers safety questions'),
      L('confirm_use', '确认用法、频率和注意事项', ['wie oft', 'wie nehme', 'wie lange', 'beachten', 'zusammen mit'], 'Learner confirms how to use the medicine'),
    ], hard: 'the pharmacist offers two products with different use instructions',
  },
  {
    key: 'healthcare.family_member_doctor', domain: 'healthcare',
    en: 'Taking a Child or Family Member to the Doctor', de: 'Ein Familienmitglied zum Arzt begleiten', zh: '陪孩子或家人看医生', minutes: 9,
    learner: 'Adult accompanying a fictional family member', tutor: 'Doctor balancing questions to the patient and accompanying adult',
    setting: 'A fictional consultation with no real child or family health data.', opening: 'Guten Tag. Was ist heute passiert, und wer möchte zuerst erzählen?',
    skills: ['communication.describe_problem', 'communication.explain_timeline', 'communication.ask_clarification'],
    tasks: [
      S('explain_observations', '说明自己观察到的情况，并区分事实和推测', 'Learner reports fictional observations about the family member without claiming certainty about a diagnosis.', 'Learner reports observations clearly'),
      S('support_answers', '补充时间线，同时让家人本人有表达空间', 'Learner adds useful timeline information without dominating or contradicting the fictional patient.', 'Learner supports the consultation appropriately'),
      L('confirm_plan', '确认照护建议、用药或复诊安排', ['was sollen wir', 'wie oft', 'wann wieder', 'worauf achten', 'richtig verstanden'], 'Learner confirms the care plan'),
    ], hard: 'the patient gives one vague answer and the learner must clarify without speaking over them',
  },
  {
    key: 'administration.address_registration', domain: 'administration',
    en: "Registering Your Address at the Citizen's Office", de: 'Den Wohnsitz beim Bürgeramt anmelden', zh: '在市民服务处登记住址', minutes: 8,
    learner: 'Resident completing a fictional address registration', tutor: 'Citizen-office clerk checking required steps',
    setting: 'A fictional Bürgeramt appointment without real addresses or document numbers.', opening: 'Guten Tag. Sie möchten Ihren Wohnsitz anmelden?',
    skills: ['communication.confirm_details', 'communication.ask_clarification'],
    tasks: [
      S('state_request', '说明要办理住址登记以及虚构的搬家日期', 'Learner states the registration request and an invented move-in date.', 'Learner states the administrative request'),
      L('clarify_documents', '确认所需材料是否齐全', ['welche unterlagen', 'brauche ich', 'wohnungsgeberbestätigung', 'personalausweis', 'fehlt'], 'Learner clarifies required documents'),
      S('confirm_completion', '确认办理结果和后续事项', 'Learner confirms whether registration is complete and what, if anything, must happen next.', 'Learner confirms the outcome'),
    ], hard: 'one document is incomplete and the clerk explains two ways to provide it',
  },
  {
    key: 'administration.immigration_office', domain: 'administration',
    en: 'Talking to the Immigration Office', de: 'Mit der Ausländerbehörde sprechen', zh: '与移民局沟通', minutes: 9,
    learner: 'Resident asking about a fictional residence-permit procedure', tutor: 'Immigration-office clerk explaining procedural steps',
    setting: 'A fictional immigration-office appointment with no real case numbers or status data.', opening: 'Guten Tag. Um welches Anliegen geht es bei Ihrem Termin?',
    skills: ['communication.ask_clarification', 'communication.confirm_details', 'communication.polite_request'],
    tasks: [
      S('explain_case_purpose', '简洁说明来访目的和当前办理阶段', 'Learner explains the fictional procedural purpose and current stage without unnecessary personal details.', 'Learner explains the purpose clearly'),
      L('clarify_official_term', '对一个不理解的官方说法请求解释', ['was bedeutet', 'könnten sie erklären', 'noch einmal', 'nicht verstanden', 'heißt das'], 'Learner clarifies official language'),
      S('confirm_next_steps', '确认材料、期限和下一步', 'Learner summarizes required documents, timing, and the next procedural action.', 'Learner confirms next steps'),
    ], hard: 'the clerk distinguishes temporary proof from the final document and mentions a conditional deadline',
  },
  {
    key: 'administration.required_documents', domain: 'administration',
    en: 'Asking About Missing or Required Documents', de: 'Fehlende oder erforderliche Unterlagen klären', zh: '询问缺少或需要的材料', minutes: 7,
    learner: 'Applicant asking about fictional required documents', tutor: 'Administrative clerk checking a fictional checklist',
    setting: 'A public-office counter conversation without real documents.', opening: 'Guten Tag. Ich sehe, dass Ihre Unterlagen noch nicht vollständig sind.',
    skills: ['communication.ask_clarification', 'communication.confirm_details'],
    tasks: [
      L('identify_missing_items', '确认具体缺少哪些材料', ['welche unterlagen', 'was fehlt', 'welches dokument', 'noch einreichen'], 'Learner identifies missing items'),
      S('clarify_format', '询问原件、复印件、翻译或认证要求', 'Learner clarifies the required form or format of at least one document.', 'Learner clarifies document format'),
      L('confirm_submission', '确认提交方式和截止时间', ['bis wann', 'frist', 'online', 'per post', 'persönlich', 'einreichen'], 'Learner confirms submission details'),
    ], hard: 'different documents have different format and submission requirements',
  },
  {
    key: 'administration.application_status', domain: 'administration',
    en: 'Asking About the Status of an Application', de: 'Nach dem Stand eines Antrags fragen', zh: '询问申请进度', minutes: 7,
    learner: 'Applicant checking a fictional application status', tutor: 'Clerk explaining the current processing stage',
    setting: 'A phone call about a fictional application without a real case number.', opening: 'Guten Tag. Wie kann ich Ihnen bei Ihrem Antrag helfen?',
    skills: ['communication.polite_request', 'communication.ask_clarification', 'communication.confirm_details'],
    tasks: [
      L('request_status', '礼貌询问申请当前进度', ['stand meines antrags', 'bearbeitungsstand', 'wie weit', 'status', 'nachfragen'], 'Learner requests the status'),
      S('understand_stage', '弄清申请目前处于哪个阶段以及是否有阻碍', 'Learner asks enough follow-up questions to understand the current stage and any blocker.', 'Learner understands the processing stage'),
      L('confirm_timing', '确认预计时间和再次查询方式', ['wie lange', 'wann', 'bearbeitungszeit', 'wieder melden', 'benachrichtigt'], 'Learner confirms timing and follow-up'),
    ], hard: 'the clerk cannot give an exact date and the learner must obtain a useful conditional answer',
  },
  {
    key: 'administration.tax_question', domain: 'administration',
    en: 'Handling Tax or Official Administration Questions', de: 'Eine Steuer- oder Verwaltungsfrage klären', zh: '处理税务或官方行政问题', minutes: 9,
    learner: 'Resident asking about a fictional official letter or tax form', tutor: 'Administrative service employee explaining general procedure, not giving legal advice',
    setting: 'A fictional service call about an official form; no real tax identifiers or financial data.', opening: 'Guten Tag. Welche Frage haben Sie zu dem Schreiben?',
    skills: ['communication.ask_clarification', 'communication.describe_problem', 'communication.confirm_details'],
    tasks: [
      S('identify_question', '指出信件或表格中不理解的部分', 'Learner identifies the fictional section or instruction that needs clarification.', 'Learner identifies the official question'),
      L('clarify_action', '确认自己需要填写、提供或支付什么', ['muss ich', 'eintragen', 'nachweis', 'zahlen', 'einreichen', 'bedeutet'], 'Learner clarifies the required action'),
      S('summarize_next_step', '用自己的话复述期限和下一步', 'Learner summarizes the procedural next step and deadline without seeking personalized legal or tax advice.', 'Learner summarizes the procedure'),
    ], hard: 'the form contains two similar sections and one conditional exception',
  },
  {
    key: 'workplace.colleague_small_talk', domain: 'workplace',
    en: 'Making Small Talk with Colleagues', de: 'Small Talk mit Kolleginnen und Kollegen', zh: '与同事寒暄', minutes: 6,
    learner: 'Employee chatting briefly before work or during a break', tutor: 'Friendly colleague who shares and asks follow-up questions',
    setting: 'An office kitchen or break area on a normal workday.', opening: 'Guten Morgen! Wie war dein Wochenende?',
    skills: ['communication.keep_conversation', 'communication.smalltalk.weekend'],
    tasks: [
      S('share_personal_update', '用两三个相关句子分享一个轻松话题', 'Learner gives a multi-sentence, non-sensitive update appropriate for workplace small talk.', 'Learner shares an appropriate update'),
      L('ask_reciprocal', '反问同事并表现出兴趣', ['und du', 'und bei dir', 'wie war dein', 'was hast du'], 'Learner asks a reciprocal question'),
      S('react_and_continue', '对同事的回答作出回应并继续一次对话', 'Learner reacts specifically to the colleague answer and adds a follow-up or related comment.', 'Learner sustains the exchange'),
    ], hard: 'the colleague uses colloquial phrasing and introduces an unexpected but appropriate topic',
  },
  {
    key: 'workplace.team_update', domain: 'workplace',
    en: 'Giving an Update in a Daily or Team Meeting', de: 'Ein Update im Teammeeting geben', zh: '在每日站会或团队会议中汇报进展', minutes: 8,
    learner: 'Team member giving a fictional work update', tutor: 'Meeting facilitator asking concise follow-up questions',
    setting: 'A daily stand-up or weekly team meeting about a fictional project.', opening: 'Dann bist du dran. Was ist seit dem letzten Meeting passiert?',
    skills: ['communication.give_status_update', 'fluency.longer_answer', 'communication.confirm_details'],
    tasks: [
      S('report_progress', '说明已完成和正在进行的工作', 'Learner distinguishes completed work from current work in a structured update.', 'Learner reports progress clearly'),
      L('name_blocker', '说明一个阻碍、风险或需要的支持', ['problem', 'blockiert', 'warte auf', 'brauche', 'risiko', 'verzöger'], 'Learner identifies a blocker or support need'),
      S('commit_next_step', '说明下一步和预计完成时间', 'Learner states a concrete next action and realistic fictional timing.', 'Learner commits to a next step'),
    ], hard: 'the facilitator questions the priority and asks for a revised plan',
  },
  {
    key: 'workplace.ask_clarification', domain: 'workplace',
    en: 'Asking for Clarification at Work', de: 'Bei der Arbeit um Klärung bitten', zh: '在工作中请求澄清', minutes: 7,
    learner: 'Employee clarifying a fictional task or instruction', tutor: 'Colleague assigning work with one intentionally ambiguous detail',
    setting: 'A workplace conversation about a new fictional task.', opening: 'Kannst du bitte die Auswertung vorbereiten und sie wie letztes Mal abstimmen?',
    skills: ['communication.ask_clarification', 'communication.confirm_details'],
    tasks: [
      L('signal_uncertainty', '明确指出自己不确定的部分', ['nicht ganz klar', 'was genau', 'wie meinst du', 'welche', 'beziehst du dich'], 'Learner signals the ambiguity'),
      S('ask_specific_questions', '用具体问题确认范围、负责人或期限', 'Learner asks targeted questions that resolve scope, ownership, and timing rather than asking only for repetition.', 'Learner resolves key task details'),
      L('summarize_task', '用自己的话复述任务并确认理解', ['richtig verstanden', 'das heißt', 'also soll ich', 'zusammengefasst'], 'Learner summarizes the clarified task'),
    ], hard: 'two assumptions are ambiguous and one initial answer is incomplete',
  },
  {
    key: 'workplace.express_opinion', domain: 'workplace',
    en: 'Expressing Your Opinion in a Meeting', de: 'Im Meeting eine Meinung vertreten', zh: '在会议中表达观点', minutes: 8,
    learner: 'Team member giving an opinion about a fictional work decision', tutor: 'Meeting colleague inviting and testing the opinion',
    setting: 'A team meeting choosing between two fictional approaches.', opening: 'Wie siehst du das? Welche Lösung wäre aus deiner Sicht besser?',
    skills: ['communication.express_opinion', 'communication.compare_options', 'fluency.longer_answer'],
    tasks: [
      L('state_position', '明确表达自己的立场', ['ich denke', 'meiner meinung nach', 'aus meiner sicht', 'ich würde'], 'Learner states a clear position'),
      S('give_reasons', '用至少两个相关理由支持观点', 'Learner supports the opinion with at least two relevant reasons or one reason plus a concrete example.', 'Learner supports the opinion'),
      S('respond_to_question', '回应质疑并根据新信息补充或调整观点', 'Learner responds directly to a challenge and maintains, qualifies, or revises the position coherently.', 'Learner handles a challenge'),
    ], hard: 'a colleague presents a strong counterargument and asks about tradeoffs',
  },
  {
    key: 'workplace.disagree_politely', domain: 'workplace',
    en: 'Disagreeing Politely with a Colleague', de: 'Einer Kollegin oder einem Kollegen höflich widersprechen', zh: '礼貌地不同意同事', minutes: 8,
    learner: 'Employee disagreeing about a fictional plan', tutor: 'Colleague advocating a different approach',
    setting: 'A one-to-one or small-team discussion about work priorities.', opening: 'Ich würde vorschlagen, dass wir alles auf nächste Woche verschieben.',
    skills: ['communication.disagree_politely', 'communication.express_opinion', 'communication.negotiate_solution'],
    tasks: [
      S('acknowledge_view', '先承认同事观点中的合理部分', 'Learner acknowledges the colleague perspective before disagreeing.', 'Learner acknowledges the other view'),
      L('state_disagreement', '礼貌而明确地表达不同意见', ['sehe ich anders', 'bin nicht ganz einverstanden', 'ich verstehe, aber', 'anderer meinung'], 'Learner disagrees politely'),
      S('propose_compromise', '提出替代方案并协商折中', 'Learner proposes a workable alternative and responds to negotiation.', 'Learner negotiates a compromise'),
    ], hard: 'the colleague pushes back twice and the compromise must protect two competing priorities',
  },
  {
    key: 'career.interview_introduction', domain: 'career',
    en: 'Introducing Yourself in a Job Interview', de: 'Sich im Vorstellungsgespräch vorstellen', zh: '在求职面试中自我介绍', minutes: 8,
    learner: 'Candidate introducing a fictional professional profile', tutor: 'Interviewer opening a structured interview',
    setting: 'A fictional job interview; no real employer or personal identifiers are required.', opening: 'Willkommen. Erzählen Sie uns bitte kurz etwas über sich.',
    skills: ['communication.introduce_self', 'fluency.longer_answer'],
    tasks: [
      S('give_overview', '用有条理的方式概述职业背景', 'Learner gives a concise fictional professional overview with a clear beginning and sequence.', 'Learner gives a structured overview'),
      S('connect_to_role', '说明关键能力与应聘岗位的关系', 'Learner connects at least one skill or experience to the fictional role.', 'Learner connects experience to the role'),
      L('state_motivation', '说明为什么对该岗位感兴趣', ['interessiere mich', 'motiviert', 'möchte', 'reizt mich', 'passt zu'], 'Learner explains motivation'),
    ], hard: 'the interviewer interrupts with a specific follow-up and asks for a shorter summary',
  },
  {
    key: 'career.work_experience', domain: 'career',
    en: 'Explaining Your Work Experience', de: 'Berufserfahrung erklären', zh: '说明工作经验', minutes: 9,
    learner: 'Candidate describing fictional work experience', tutor: 'Interviewer probing responsibilities and outcomes',
    setting: 'A fictional interview focused on past experience.', opening: 'Welche Erfahrung aus Ihrer bisherigen Laufbahn ist für diese Stelle besonders relevant?',
    skills: ['communication.describe_experience', 'fluency.longer_answer'],
    tasks: [
      S('describe_responsibility', '说明一个岗位中的职责和工作环境', 'Learner clearly describes a fictional role, responsibilities, and context.', 'Learner explains responsibilities'),
      S('give_example', '用具体例子说明自己如何处理一项任务或问题', 'Learner gives a structured example covering situation, action, and result.', 'Learner provides evidence through an example'),
      S('reflect_learning', '说明从这段经历中学到了什么', 'Learner reflects on a skill or lesson gained and its relevance now.', 'Learner reflects on the experience'),
    ], hard: 'the interviewer asks for measurable impact and probes the learner exact contribution',
  },
  {
    key: 'career.common_interview_questions', domain: 'career',
    en: 'Answering Common Interview Questions', de: 'Typische Interviewfragen beantworten', zh: '回答常见面试问题', minutes: 9,
    learner: 'Candidate answering fictional interview questions', tutor: 'Interviewer asking about motivation, strengths, and a challenge',
    setting: 'A realistic but fictional German job interview.', opening: 'Warum möchten Sie gerade bei uns arbeiten?',
    skills: ['communication.describe_experience', 'communication.express_opinion', 'fluency.longer_answer'],
    tasks: [
      S('answer_motivation', '回答应聘动机并联系岗位特点', 'Learner gives a specific, role-related motivation rather than a generic compliment.', 'Learner answers the motivation question'),
      S('support_strength', '说明一个优势并提供例子', 'Learner names a relevant strength and supports it with a concrete fictional example.', 'Learner substantiates a strength'),
      S('discuss_challenge', '诚实而建设性地谈论一个挑战和改进方法', 'Learner describes a manageable challenge and a credible action taken to improve.', 'Learner handles a development question'),
    ], hard: 'the interviewer challenges a vague answer and asks for a second example',
  },
  {
    key: 'career.salary_conditions', domain: 'career',
    en: 'Discussing Salary and Job Conditions', de: 'Gehalt und Arbeitsbedingungen besprechen', zh: '讨论薪资和工作条件', minutes: 9,
    learner: 'Candidate discussing fictional offer conditions', tutor: 'Recruiter explaining salary, hours, and benefits',
    setting: 'A fictional late-stage recruitment conversation with no real financial data.', opening: 'Lassen Sie uns noch über Ihre Erwartungen und die Rahmenbedingungen sprechen.',
    skills: ['communication.discuss_conditions', 'communication.negotiate_solution', 'communication.ask_clarification'],
    tasks: [
      L('state_expectation', '礼貌说明虚构的薪资或条件期望', ['meine vorstellung', 'erwarte', 'wichtig wäre', 'gehaltsvorstellung', 'arbeitszeit'], 'Learner states an expectation'),
      S('clarify_package', '询问工作时间、休假、远程办公或福利细节', 'Learner asks targeted questions about at least two relevant conditions.', 'Learner clarifies the overall package'),
      S('negotiate_response', '回应方案并提出优先事项或折中', 'Learner evaluates the offer, names a priority, and negotiates or agrees a next step professionally.', 'Learner negotiates conditions'),
    ], hard: 'the salary is fixed but two non-salary conditions are negotiable',
  },
  {
    key: 'career.performance_development', domain: 'career',
    en: 'Having a Performance or Career Development Conversation', de: 'Ein Leistungs- oder Entwicklungsgespräch führen', zh: '进行绩效或职业发展对话', minutes: 10,
    learner: 'Employee discussing fictional performance and development goals', tutor: 'Manager giving balanced feedback and discussing opportunities',
    setting: 'A fictional annual development conversation.', opening: 'Wie blickst du selbst auf die letzten Monate zurück?',
    skills: ['communication.describe_experience', 'communication.express_opinion', 'communication.discuss_conditions'],
    tasks: [
      S('reflect_performance', '总结做得好的方面和一个需要改进的方面', 'Learner gives a balanced reflection supported by fictional work examples.', 'Learner reflects on performance'),
      S('respond_feedback', '回应经理的反馈并提出澄清问题', 'Learner responds constructively to feedback and clarifies one point rather than only agreeing.', 'Learner engages with feedback'),
      L('propose_goal', '提出具体的发展目标和所需支持', ['ziel', 'entwickeln', 'weiterbildung', 'unterstützung', 'möchte lernen'], 'Learner proposes a development goal'),
    ], hard: 'the manager priorities differ from the learner goal and a joint plan must be negotiated',
  },
  {
    key: 'social_life.first_meeting', domain: 'social_life',
    en: 'Meeting Someone for the First Time', de: 'Jemanden zum ersten Mal treffen', zh: '第一次认识某人', minutes: 7,
    learner: 'Person meeting another guest at a social event', tutor: 'Friendly new acquaintance',
    setting: 'A neighborhood event, class, or informal gathering.', opening: 'Hallo, ich glaube, wir kennen uns noch nicht. Ich bin Alex.',
    skills: ['communication.introduce_self', 'communication.keep_conversation'],
    tasks: [
      S('introduce_self', '自然地介绍自己并提供合适的基本信息', 'Learner gives a brief, non-sensitive introduction appropriate to the setting.', 'Learner introduces themselves naturally'),
      L('discover_common_ground', '通过问题寻找共同话题', ['wie kennst du', 'wohnst du', 'machst du auch', 'interessierst du dich', 'bist du zum ersten mal'], 'Learner asks questions that could reveal common ground'),
      S('build_connection', '围绕共同点继续交流并自然结束或交换后续安排', 'Learner develops one shared topic and closes or suggests a natural next social step.', 'Learner builds a connection'),
    ], hard: 'the acquaintance gives an unexpected answer and asks the learner to explain one interest',
  },
  {
    key: 'social_life.weekend_talk', domain: 'social_life',
    en: 'Talking About Your Weekend', de: 'Über das Wochenende sprechen', zh: '聊周末', minutes: 7,
    learner: 'Person chatting about a fictional or generic weekend', tutor: 'Friend or acquaintance sharing their weekend too',
    setting: 'A casual conversation on Monday.', opening: 'Na, wie war dein Wochenende?',
    skills: ['communication.smalltalk.weekend', 'communication.keep_conversation', 'fluency.longer_answer'],
    tasks: [
      S('tell_weekend_story', '按顺序讲述一两件周末发生的事', 'Learner tells a coherent short weekend story with connected clauses.', 'Learner tells a coherent weekend story'),
      L('add_evaluation', '表达感受或评价并说明原因', ['war schön', 'hat spaß gemacht', 'anstrengend', 'weil', 'leider', 'zum glück'], 'Learner adds an evaluation'),
      S('exchange_followups', '询问对方周末并回应对方的回答', 'Learner asks reciprocally and reacts specifically to the answer.', 'Learner makes the exchange reciprocal'),
    ], hard: 'the listener asks about sequence, motivation, and one surprising detail',
  },
  {
    key: 'social_life.join_group', domain: 'social_life',
    en: 'Joining a Group Conversation', de: 'Sich an einem Gruppengespräch beteiligen', zh: '加入多人对话', minutes: 8,
    learner: 'New participant joining an ongoing conversation', tutor: 'Two-person group represented by one conversational voice',
    setting: 'An informal group discussing weekend plans or a local event.', opening: 'Wir überlegen gerade, was man am Samstag zusammen machen könnte.',
    skills: ['communication.keep_conversation', 'communication.express_opinion', 'communication.ask_clarification'],
    tasks: [
      S('enter_conversation', '用与当前话题相关的话自然加入', 'Learner enters without abruptly changing topic and references what was already said.', 'Learner enters the group naturally'),
      L('contribute_view', '提出自己的想法或相关经验', ['ich finde', 'ich würde', 'bei mir', 'meiner meinung', 'vielleicht könnten'], 'Learner contributes a relevant view'),
      S('include_others', '回应一位参与者并邀请另一位表达', 'Learner responds to one contribution and helps circulate the conversation.', 'Learner participates collaboratively'),
    ], hard: 'speakers hold different views and the learner must find an appropriate moment to enter',
  },
  {
    key: 'social_life.invitations', domain: 'social_life',
    en: 'Inviting Someone and Responding to Invitations', de: 'Jemanden einladen und auf Einladungen reagieren', zh: '邀请别人并回应邀请', minutes: 7,
    learner: 'Person arranging a casual social plan', tutor: 'Friend or acquaintance responding to the invitation',
    setting: 'A conversation about a fictional weekend activity.', opening: 'Hast du am Wochenende schon etwas vor?',
    skills: ['communication.polite_request', 'communication.negotiate_solution', 'communication.confirm_details'],
    tasks: [
      L('make_invitation', '提出具体而自然的邀请', ['hast du lust', 'möchtest du', 'wollen wir', 'kommst du mit'], 'Learner makes an invitation'),
      S('handle_response', '根据接受、犹豫或拒绝作出合适回应', 'Learner responds without pressure and adapts appropriately to the other person answer.', 'Learner handles the response appropriately'),
      L('confirm_plan', '协商并确认时间、地点或后续联系', ['wann', 'wo treffen', 'passt dir', 'schreibe dir', 'dann um'], 'Learner confirms the plan'),
    ], hard: 'the first plan conflicts with the other person schedule and an alternative must be negotiated',
  },
  {
    key: 'social_life.keep_talking', domain: 'social_life',
    en: 'Keeping a Conversation Going When You Do Not Know What to Say', de: 'Ein Gespräch trotz Unsicherheit weiterführen', zh: '不知道说什么时继续对话', minutes: 7,
    learner: 'Person practising conversation-repair strategies', tutor: 'Patient acquaintance who gives realistic conversational cues',
    setting: 'A casual conversation where the initial topic runs out.', opening: 'Und sonst so? Was beschäftigt dich gerade?',
    skills: ['communication.keep_conversation', 'communication.ask_clarification'],
    tasks: [
      L('use_time_gaining', '使用自然的填充语争取思考时间', ['gute frage', 'lass mich überlegen', 'wie soll ich sagen', 'also', 'ehrlich gesagt'], 'Learner gains time naturally'),
      S('pick_up_detail', '抓住对方刚才提到的一个细节继续追问', 'Learner uses a detail from the partner previous turn to create a relevant follow-up.', 'Learner picks up a conversational thread'),
      S('shift_topic', '当前话题结束时自然转到相关话题', 'Learner makes a connected topic shift rather than stopping or introducing an unrelated subject.', 'Learner shifts topic smoothly'),
    ], hard: 'the partner gives one short answer and one unfamiliar reference that needs clarification',
  },
  {
    key: 'family_children.school_staff', domain: 'family_children',
    en: 'Talking to Kindergarten or School Staff', de: 'Mit Kita- oder Schulpersonal sprechen', zh: '与幼儿园或学校工作人员沟通', minutes: 8,
    learner: 'Parent asking staff about a fictional routine issue', tutor: 'Teacher or educator explaining expectations',
    setting: 'A fictional school or daycare conversation with no real child data.', opening: 'Guten Morgen. Sie wollten kurz etwas besprechen?',
    skills: ['communication.describe_problem', 'communication.ask_clarification', 'communication.confirm_details'],
    tasks: [
      S('raise_topic', '清楚说明要沟通的日常事项', 'Learner explains a fictional routine question or concern without real identifying details.', 'Learner raises the topic clearly'),
      L('ask_expectation', '询问学校或幼儿园的规定和期望', ['was sollen wir', 'wie ist die regel', 'müssen wir', 'brauchen sie', 'wie machen wir'], 'Learner clarifies expectations'),
      S('agree_action', '商定家长和工作人员各自的下一步', 'Learner confirms what each side will do and when to follow up.', 'Learner agrees next actions'),
    ], hard: 'the staff member explains a policy exception and asks the parent to choose between two follow-up routes',
  },
  {
    key: 'family_children.development_performance', domain: 'family_children',
    en: 'Discussing Your Child’s Development or School Performance', de: 'Entwicklung oder schulische Leistung besprechen', zh: '讨论孩子的发展或学习表现', minutes: 10,
    learner: 'Parent discussing a fictional child profile', tutor: 'Teacher describing balanced fictional observations',
    setting: 'A fictional school or daycare meeting; no real child health or performance data.', opening: 'Ich würde gern mit Ihnen besprechen, was in letzter Zeit gut läuft und wo wir noch unterstützen können.',
    skills: ['communication.ask_clarification', 'communication.express_opinion', 'communication.negotiate_solution'],
    tasks: [
      S('understand_observation', '听取并核实老师的具体观察', 'Learner asks for examples and distinguishes observed behavior from a broad label.', 'Learner clarifies the observation'),
      S('share_context', '补充家庭中观察到的虚构情况', 'Learner adds relevant fictional context without dismissing the teacher perspective.', 'Learner shares complementary context'),
      L('agree_support', '共同制定一项具体支持措施和复查时间', ['vereinbaren', 'unterstützen', 'üben', 'beobachten', 'noch einmal sprechen'], 'Learner agrees a support plan'),
    ], hard: 'home and school observations differ and a neutral joint plan must be developed',
  },
  {
    key: 'family_children.call_in_sick', domain: 'family_children',
    en: 'Calling in Sick for Your Child', de: 'Ein Kind krankmelden', zh: '为孩子请病假', minutes: 6,
    learner: 'Parent reporting a fictional child absence', tutor: 'School or daycare administrator recording the absence',
    setting: 'A fictional phone call with no real name, diagnosis, or identifying information.', opening: 'Guten Morgen, Schulbüro. Was kann ich für Sie tun?',
    skills: ['communication.explain_timeline', 'communication.confirm_details'],
    tasks: [
      L('report_absence', '说明孩子今天不能到校以及预计缺席时间', ['krankmelden', 'bleibt zu hause', 'kann heute nicht', 'fehlt', 'voraussichtlich'], 'Learner reports the absence'),
      S('give_minimal_context', '只提供必要的虚构信息，不透露敏感细节', 'Learner gives only a general invented reason and expected duration when asked.', 'Learner provides proportionate context'),
      L('confirm_requirements', '确认是否需要证明、作业或再次通知', ['attest', 'bescheinigung', 'hausaufgaben', 'noch einmal melden', 'bescheid geben'], 'Learner confirms follow-up requirements'),
    ], hard: 'the administrator explains different requirements depending on how long the absence lasts',
  },
  {
    key: 'family_children.other_parents', domain: 'family_children',
    en: 'Talking to Other Parents at School or the Playground', de: 'Mit anderen Eltern in Schule oder auf dem Spielplatz sprechen', zh: '在学校或游乐场与其他家长交谈', minutes: 7,
    learner: 'Parent making casual conversation using fictional family details', tutor: 'Another parent open to friendly conversation',
    setting: 'A school pickup area or playground; all family details are invented.', opening: 'Hallo, ich glaube, unsere Kinder sind in derselben Gruppe, oder?',
    skills: ['communication.keep_conversation', 'communication.introduce_self'],
    tasks: [
      S('respond_introduction', '自然介绍自己并回应对方', 'Learner gives a brief, privacy-safe introduction and responds warmly.', 'Learner opens the parent conversation'),
      L('ask_shared_context', '围绕学校、活动或周边环境提出合适问题', ['welche gruppe', 'wie lange', 'kommt ihr oft', 'findest du', 'weißt du'], 'Learner asks about shared context'),
      S('maintain_boundaries', '友好交流，同时避开过于私密的问题', 'Learner keeps the conversation going with appropriate non-sensitive topics and redirects if needed.', 'Learner maintains appropriate social boundaries'),
    ], hard: 'the other parent asks one question the learner should answer generally rather than with private detail',
  },
  {
    key: 'family_children.parent_teacher_meeting', domain: 'family_children',
    en: 'Attending a Parent-Teacher Meeting', de: 'An einem Eltern-Lehrer-Gespräch teilnehmen', zh: '参加家长会谈', minutes: 10,
    learner: 'Parent in a fictional individual teacher meeting', tutor: 'Teacher reviewing strengths, concerns, and next steps',
    setting: 'A fictional parent-teacher conference without real child records.', opening: 'Schön, dass Sie da sind. Ich würde gern mit den Stärken beginnen.',
    skills: ['communication.ask_clarification', 'communication.express_opinion', 'communication.negotiate_solution', 'fluency.longer_answer'],
    tasks: [
      S('discuss_strengths', '回应老师对优势的观察并补充例子', 'Learner engages with a fictional strength and adds relevant home context.', 'Learner discusses strengths collaboratively'),
      L('clarify_concern', '对需要改进的方面询问具体例子和期望', ['beispiel', 'was genau', 'wie oft', 'was erwarten', 'woran merken'], 'Learner clarifies the concern'),
      S('create_joint_plan', '与老师商定学校和家庭都能执行的计划', 'Learner negotiates a concrete two-sided support plan and a follow-up point.', 'Learner creates a joint plan'),
    ], hard: 'the parent and teacher initially prioritize different concerns and must agree one shared focus',
  },
];

const vocabularyPacks = JSON.parse(fs.readFileSync('content/scenario-vocabulary.v1.json', 'utf8'));

const outputDir = path.join(process.cwd(), 'content', 'scenarios');
fs.mkdirSync(outputDir, { recursive: true });
const checkOnly = process.argv.includes('--check');
const expectedFiles = new Set();
const staleFiles = [];

for (const item of scenarios) {
  const domain = domains[item.domain];
  const objectives = item.tasks.map((task) => ({
    key: task.key,
    required: true,
    description: task.success,
    localizedText: { 'zh-CN': task.text },
    checks: [{ checkKey: `${task.key}_check`, type: 'learner_produced', matcher: task.matcher }],
  }));
  const definition = {
    scenarioKey: item.key,
    version: 1,
    schemaVersion: 1,
    titleDe: item.de,
    // Catalog translations are optional deployment assets. They do not define
    // which learner languages the coaching model may explain in.
    localizedTitles: { 'de-DE': item.de, 'zh-CN': item.zh },
    domain: item.domain,
    cefrMin: 'B1',
    cefrMax: 'B2',
    estimatedMinutes: item.minutes,
    learnerRole: item.learner,
    tutorRole: item.tutor,
    setting: item.setting,
    objectives,
    successCriteria: item.tasks.map((task) => task.success),
    minMeaningfulSpokenTurns: item.minutes >= 9 ? 6 : 5,
    targetSkillKeys: [...new Set([...item.skills, domain.skill])],
    targetExpressionKeys: [],
    opening: { de: item.opening },
    difficultyControls: {
      easy: 'slow pace, direct questions, explicit options, and one conversational move at a time',
      standard: 'natural B1 pace, relevant follow-up questions, and one detail that requires clarification',
      hard: `natural B2 pace; ${item.hard}`,
    },
    allowedHints: { maxLevel: 3, levels: { 1: 'keyword', 2: 'sentence_frame', 3: 'full_model_answer' }, perTurnLimit: 1 },
    completionConditions: {
      minMeaningfulSpokenTurns: item.minutes >= 9 ? 6 : 5,
      requiredObjectiveKeys: item.tasks.map((task) => task.key),
      maxDurationSeconds: Math.min(900, item.minutes * 100),
      tutorMayCloseScene: true,
    },
    feedbackFocusHints: item.skills,
  };
  // Published v1 remains byte-for-byte stable; vocabulary ships in v2.
  for (const version of [1, 2]) {
    const current =
      version === 1
        ? definition
        : {
            ...definition,
            version: 2,
            targetExpressionKeys: vocabularyPacks[item.key],
          };
    if (version === 2 && !current.targetExpressionKeys?.length) {
      throw new Error(`Missing vocabulary pack: ${item.key}`);
    }
    const file = path.join(outputDir, `${item.key}.v${version}.json`);
    const expected = `${JSON.stringify(current, null, 2)}\n`;
    expectedFiles.add(path.basename(file));
    if (checkOnly) {
      if (!fs.existsSync(file) || fs.readFileSync(file, 'utf8') !== expected) {
        staleFiles.push(path.basename(file));
      }
    } else {
      fs.writeFileSync(file, expected, 'utf8');
    }
  }
}

if (checkOnly) {
  for (const filename of fs.readdirSync(outputDir).filter((name) => name.endsWith('.json'))) {
    if (!expectedFiles.has(filename)) staleFiles.push(filename);
  }
  if (staleFiles.length > 0) {
    throw new Error(`Scenario catalog is stale: ${staleFiles.sort().join(', ')}`);
  }
  console.log(`Verified ${scenarios.length} Scenarios across two generated versions.`);
} else {
  console.log(`Generated two versions for ${scenarios.length} Scenarios.`);
}

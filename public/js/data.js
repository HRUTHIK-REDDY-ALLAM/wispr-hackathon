// Sample content for Vaachak: languages, reading levels, passages, practice sets and students.

export const LANGUAGES = {
  hi: { code: 'hi', label: 'हिन्दी', english: 'Hindi', tts: 'hi-IN' },
  te: { code: 'te', label: 'తెలుగు', english: 'Telugu', tts: 'te-IN' },
  en: { code: 'en', label: 'English', english: 'English', tts: 'en-IN' },
};

// ASER-style reading levels, lowest to highest.
export const LEVELS = ['Beginner', 'Letter', 'Word', 'Paragraph', 'Story'];

export const LEVEL_INFO = {
  Beginner: { color: '#be123c', soft: '#ffe4e6', about: 'Cannot read letters yet' },
  Letter: { color: '#c2410c', soft: '#ffedd5', about: 'Reads letters, not yet words' },
  Word: { color: '#a16207', soft: '#fef9c3', about: 'Reads simple words' },
  Paragraph: { color: '#0e7490', soft: '#cffafe', about: 'Reads a short paragraph (Class 1 text)' },
  Story: { color: '#15803d', soft: '#dcfce7', about: 'Reads a story (Class 2 text and above)' },
};

// The level a child should have reached by the end of each class.
export const EXPECTED_LEVEL = { 1: 'Word', 2: 'Paragraph', 3: 'Story', 4: 'Story', 5: 'Story' };

// One passage per class (1-5) per language, 40-60 words each.
// `answers` are the accepted answer words for the comprehension question.
export const PASSAGES = [
  // ---------------- English ----------------
  {
    id: 'en-1', language: 'en', grade: 1, title: 'My Cat',
    text: 'I have a small cat. Her name is Minu. She is white and soft. Minu likes to drink milk. She sleeps on my bed. In the morning she plays with a red ball. I give her food every day. I love my cat and she loves me too.',
    question: 'What does Minu like to drink?',
    answers: ['milk'],
  },
  {
    id: 'en-2', language: 'en', grade: 2, title: 'Paper Boats',
    text: 'Dark clouds came over the village. Soon it began to rain. Ravi and his sister ran outside. They made paper boats and put them in the water. The boats sailed fast down the street. Their mother called them inside. She gave them hot tea and a towel. The children were happy and wet.',
    question: 'What did Ravi and his sister make?',
    answers: ['boat', 'boats'],
  },
  {
    id: 'en-3', language: 'en', grade: 3, title: 'The Village Market',
    text: 'Every Sunday there is a big market in our village. Farmers bring fresh vegetables, fruits and rice. My grandmother takes me with her. She buys tomatoes, onions and green chillies. I carry the cloth bag. The market is noisy and full of colours. At the end, grandmother buys me a sweet jalebi. It is my favourite day.',
    question: 'On which day is the market held?',
    answers: ['sunday', 'sundays'],
  },
  {
    id: 'en-4', language: 'en', grade: 4, title: 'The Old Banyan Tree',
    text: 'Near our school stands an old banyan tree. Its branches spread wide like a giant umbrella. In summer, children sit in its cool shade and eat lunch. Birds build nests high in its leaves. Monkeys sometimes jump from branch to branch. The elders say the tree is more than a hundred years old. We all promise to protect it.',
    question: 'What do birds build in the tree?',
    answers: ['nest', 'nests'],
  },
  {
    id: 'en-5', language: 'en', grade: 5, title: 'Saving Water',
    text: "Last summer, the well in Lakshmi's village dried up. Women walked many kilometres to fetch water. Lakshmi wanted to help. She told her friends to collect rainwater from rooftops in big drums. They also fixed leaking taps at the school. Soon other families did the same. When the monsoon came, the village stored enough water for months.",
    question: 'Where did Lakshmi and her friends collect rainwater from?',
    answers: ['roof', 'roofs', 'rooftop', 'rooftops', 'terrace'],
  },

  // ---------------- Hindi ----------------
  {
    id: 'hi-1', language: 'hi', grade: 1, title: 'मेरी गाय',
    text: 'मेरे घर में एक गाय है। उसका नाम गौरी है। गौरी का रंग सफ़ेद है। वह हरी घास खाती है। गौरी हमें मीठा दूध देती है। मैं रोज़ उसे पानी पिलाता हूँ। गौरी मुझे देखकर खुश होती है। मुझे अपनी गाय बहुत प्यारी है।',
    question: 'गौरी क्या खाती है?',
    answers: ['घास'],
  },
  {
    id: 'hi-2', language: 'hi', grade: 2, title: 'बारिश का दिन',
    text: 'आज सुबह से बारिश हो रही थी। मीना और उसका भाई राजू खिड़की के पास बैठे थे। उन्होंने कागज़ की नाव बनाई। बारिश रुकते ही दोनों बाहर गए। उन्होंने नाव को पानी में छोड़ दिया। नाव तेज़ी से बहने लगी। दोनों ताली बजाकर हँसने लगे। माँ ने उन्हें गरम पकौड़े खिलाए।',
    question: 'मीना और राजू ने नाव किससे बनाई?',
    answers: ['कागज़', 'कागज़ की'],
  },
  {
    id: 'hi-3', language: 'hi', grade: 3, title: 'गाँव का मेला',
    text: 'हर साल हमारे गाँव में दशहरे पर मेला लगता है। मेले में झूले, खिलौने और मिठाइयों की दुकानें होती हैं। इस बार मैं अपने दादाजी के साथ गया। मैंने बड़े झूले की सवारी की। दादाजी ने मुझे लकड़ी का घोड़ा दिलाया। शाम को हमने गरम जलेबी खाई। मेला देखकर मेरा मन बहुत खुश हुआ।',
    question: 'दादाजी ने लकड़ी का कौन सा खिलौना दिलाया?',
    answers: ['घोड़ा', 'घोड़े'],
  },
  {
    id: 'hi-4', language: 'hi', grade: 4, title: 'पेड़ हमारे मित्र',
    text: 'पेड़ हमारे सच्चे मित्र हैं। वे हमें फल, फूल, लकड़ी और ठंडी छाया देते हैं। पेड़ हवा को साफ़ करते हैं और हमें जीने के लिए ऑक्सीजन देते हैं। पक्षी पेड़ों पर अपने घोंसले बनाते हैं। पेड़ बारिश लाने में भी मदद करते हैं। इसलिए हमें हर साल नए पेड़ लगाने चाहिए और उनकी देखभाल करनी चाहिए।',
    question: 'पक्षी पेड़ों पर क्या बनाते हैं?',
    answers: ['घोंसला', 'घोंसले'],
  },
  {
    id: 'hi-5', language: 'hi', grade: 5, title: 'ईमानदार किसान',
    text: 'एक गाँव में रामू नाम का एक गरीब किसान रहता था। एक दिन खेत में काम करते समय उसे सोने के सिक्कों से भरा एक घड़ा मिला। रामू ने सोचा कि यह धन उसका नहीं है। वह घड़ा लेकर सीधे गाँव के मुखिया के पास गया। मुखिया उसकी ईमानदारी से बहुत प्रभावित हुए और उसे इनाम में दो बैल दिए।',
    question: 'रामू को इनाम में क्या मिला?',
    answers: ['बैल'],
  },

  // ---------------- Telugu ----------------
  {
    id: 'te-1', language: 'te', grade: 1, title: 'మా కుక్క',
    text: 'మా ఇంట్లో ఒక కుక్క ఉంది. దాని పేరు రాజు. రాజు నల్లగా ఉంటుంది. అది రోజూ అన్నం తింటుంది. రాత్రి ఇంటికి కాపలా కాస్తుంది. నేను బడి నుంచి రాగానే రాజు తోక ఊపుతుంది. నేను రాజుతో కలిసి బంతితో ఆడుకుంటాను. రాజు అంటే నాకు చాలా ఇష్టం. మా అమ్మకు కూడా రాజు అంటే ప్రేమ.',
    question: 'కుక్క పేరు ఏమిటి?',
    answers: ['రాజు'],
  },
  {
    id: 'te-2', language: 'te', grade: 2, title: 'వాన',
    text: 'ఆకాశంలో నల్లని మేఘాలు కమ్ముకున్నాయి. కొంతసేపటికి పెద్ద వాన మొదలైంది. సీత, గోపి ఇంట్లోంచి బయటకు పరుగెత్తారు. వాళ్ళు కాగితంతో పడవలు చేశారు. ఆ పడవలను నీటిలో వదిలారు. పడవలు వేగంగా ముందుకు వెళ్ళాయి. పిల్లలు చప్పట్లు కొడుతూ నవ్వారు. అమ్మ వాళ్ళను లోపలికి పిలిచి వేడి వేడి పకోడీలు పెట్టింది. వాన అంటే పిల్లలకు ఎంతో ఇష్టం.',
    question: 'పిల్లలు పడవలను దేనితో చేశారు?',
    answers: ['కాగితం', 'కాగితంతో', 'కాగితపు'],
  },
  {
    id: 'te-3', language: 'te', grade: 3, title: 'ఆదివారం సంత',
    text: 'ప్రతి ఆదివారం మా ఊరిలో సంత జరుగుతుంది. రైతులు తాజా కూరగాయలు, పండ్లు, బియ్యం తెస్తారు. నేను మా నానమ్మతో కలిసి సంతకు వెళ్తాను. నానమ్మ టమాటాలు, ఉల్లిపాయలు, పచ్చిమిర్చి కొంటుంది. నేను సంచి మోస్తాను. సంతలో చాలా సందడిగా ఉంటుంది. చివరలో నానమ్మ నాకు తీపి జిలేబీ కొనిపెడుతుంది. ఆదివారం అంటే నాకు ఎంతో ఇష్టం.',
    question: 'సంత ఏ రోజు జరుగుతుంది?',
    answers: ['ఆదివారం'],
  },
  {
    id: 'te-4', language: 'te', grade: 4, title: 'మర్రిచెట్టు',
    text: 'మా బడి దగ్గర ఒక పెద్ద మర్రిచెట్టు ఉంది. దాని కొమ్మలు పెద్ద గొడుగులా విస్తరించి ఉంటాయి. ఎండాకాలంలో పిల్లలు దాని చల్లని నీడలో కూర్చుని భోజనం చేస్తారు. పక్షులు దాని కొమ్మల మీద గూళ్ళు కట్టుకుంటాయి. కోతులు ఒక కొమ్మ నుంచి మరో కొమ్మకు దూకుతాయి. ఈ చెట్టు వయసు వంద సంవత్సరాలకు పైనే అని పెద్దలు చెబుతారు. మేమంతా ఈ చెట్టును కాపాడుతాము.',
    question: 'పక్షులు కొమ్మల మీద ఏమి కట్టుకుంటాయి?',
    answers: ['గూళ్ళు', 'గూడు', 'గూళ్లు'],
  },
  {
    id: 'te-5', language: 'te', grade: 5, title: 'నీటి పొదుపు',
    text: 'గత వేసవిలో లక్ష్మి ఊరిలో బావి ఎండిపోయింది. ఆడవాళ్ళు నీళ్ళ కోసం చాలా దూరం నడవాల్సి వచ్చింది. లక్ష్మి సహాయం చేయాలని అనుకుంది. ఇంటి పైకప్పుల మీద పడే వాన నీటిని పెద్ద డ్రమ్ముల్లో నిల్వ చేయమని స్నేహితులకు చెప్పింది. బడిలో కారుతున్న కుళాయిలను బాగు చేయించింది. త్వరలోనే ఊరంతా అలాగే చేసింది. వర్షాకాలం వచ్చాక ఊరికి నెలల పాటు సరిపడా నీరు నిల్వ అయింది.',
    question: 'లక్ష్మి ఊరిలో ఏది ఎండిపోయింది?',
    answers: ['బావి'],
  },
];

// Practice sets: one per reading level per language.
// type "letter" and "word" items pass when the child says the item (or a form in `accept`);
// type "sentence" items pass when at least 80% of the words are read correctly.
export const PRACTICE = {
  en: {
    Beginner: { title: 'Letters', type: 'letter', items: [
      { text: 'a', accept: ['ay', 'aye', 'eh', 'ah'] },
      { text: 'm', accept: ['em', 'mm', 'im'] },
      { text: 's', accept: ['es', 'ess', 'ss'] },
      { text: 't', accept: ['tee', 'tea', 'ti'] },
      { text: 'p', accept: ['pee', 'pea', 'pe'] },
    ] },
    Letter: { title: 'Simple words', type: 'word', items: [
      { text: 'cat' }, { text: 'sun' }, { text: 'pen' }, { text: 'bag' }, { text: 'cup' },
    ] },
    Word: { title: 'Short sentences', type: 'sentence', items: [
      { text: 'I see a cat.' }, { text: 'The sun is hot.' }, { text: 'I can run.' },
      { text: 'My bag is red.' }, { text: 'We go to school.' },
    ] },
    Paragraph: { title: 'Longer sentences', type: 'sentence', items: [
      { text: 'The dog drinks water from a bowl.' }, { text: 'We play cricket in the park.' },
      { text: 'My mother makes hot rotis.' }, { text: 'The bird sits on a tall tree.' },
      { text: 'We clean our classroom every day.' },
    ] },
    Story: { title: 'Story sentences', type: 'sentence', items: [
      { text: 'Every morning I walk to school with my friends.' },
      { text: 'The farmer gave fresh mangoes to all the children.' },
      { text: 'In the rainy season the village pond is full of water.' },
      { text: 'My grandmother tells us stories about kings and queens.' },
      { text: 'We hoist the national flag on Independence Day.' },
    ] },
  },
  hi: {
    Beginner: { title: 'अक्षर', type: 'letter', items: [
      { text: 'क', accept: ['का', 'ka', 'kaa'] },
      { text: 'म', accept: ['मा', 'ma', 'maa'] },
      { text: 'स', accept: ['सा', 'sa', 'saa'] },
      { text: 'र', accept: ['रा', 'ra', 'raa'] },
      { text: 'प', accept: ['पा', 'pa', 'paa'] },
    ] },
    Letter: { title: 'सरल शब्द', type: 'word', items: [
      { text: 'घर' }, { text: 'कमल' }, { text: 'नल' }, { text: 'जल' }, { text: 'बस' },
    ] },
    Word: { title: 'छोटे वाक्य', type: 'sentence', items: [
      { text: 'मेरा नाम सीता है।' }, { text: 'गाय घास खाती है।' }, { text: 'आज धूप है।' },
      { text: 'मैं स्कूल जाता हूँ।' }, { text: 'पानी ठंडा है।' },
    ] },
    Paragraph: { title: 'लंबे वाक्य', type: 'sentence', items: [
      { text: 'मेरी माँ रोज़ सुबह खाना बनाती है।' }, { text: 'बच्चे मैदान में फुटबॉल खेल रहे हैं।' },
      { text: 'पेड़ पर एक सुंदर चिड़िया बैठी है।' }, { text: 'हम सब मिलकर कक्षा साफ़ करते हैं।' },
      { text: 'किसान खेत में धान बो रहा है।' },
    ] },
    Story: { title: 'कहानी वाले वाक्य', type: 'sentence', items: [
      { text: 'बरसात के मौसम में हमारे गाँव के तालाब पानी से भर जाते हैं।' },
      { text: 'दादी हर रात हमें राजा और रानी की कहानियाँ सुनाती हैं।' },
      { text: 'मेले में हमने झूले झूले और गरम जलेबियाँ खाईं।' },
      { text: 'हमारे विद्यालय में पंद्रह अगस्त को झंडा फहराया जाता है।' },
      { text: 'ईमानदारी और मेहनत से हर काम सफल होता है।' },
    ] },
  },
  te: {
    Beginner: { title: 'అక్షరాలు', type: 'letter', items: [
      { text: 'అ', accept: ['a'] },
      { text: 'ఆ', accept: ['aa', 'ā'] },
      { text: 'క', accept: ['కా', 'ka', 'kaa'] },
      { text: 'మ', accept: ['మా', 'ma', 'maa'] },
      { text: 'ర', accept: ['రా', 'ra', 'raa'] },
    ] },
    Letter: { title: 'సులభ పదాలు', type: 'word', items: [
      { text: 'అమ్మ' }, { text: 'నాన్న' }, { text: 'ఇల్లు' }, { text: 'పాలు' }, { text: 'బడి' },
    ] },
    Word: { title: 'చిన్న వాక్యాలు', type: 'sentence', items: [
      { text: 'ఇది నా బడి.' }, { text: 'అమ్మ వంట చేస్తుంది.' }, { text: 'ఆవు పాలు ఇస్తుంది.' },
      { text: 'నేను బడికి వెళ్తాను.' }, { text: 'ఆకాశం నీలంగా ఉంది.' },
    ] },
    Paragraph: { title: 'పెద్ద వాక్యాలు', type: 'sentence', items: [
      { text: 'మా ఊరిలో ఒక పెద్ద చెరువు ఉంది.' }, { text: 'పిల్లలు మైదానంలో ఆటలు ఆడుతున్నారు.' },
      { text: 'చెట్టు మీద ఒక అందమైన పక్షి కూర్చుంది.' }, { text: 'మేమంతా కలిసి తరగతి గదిని శుభ్రం చేస్తాము.' },
      { text: 'రైతు పొలంలో వరి నాటుతున్నాడు.' },
    ] },
    Story: { title: 'కథ వాక్యాలు', type: 'sentence', items: [
      { text: 'వర్షాకాలంలో మా ఊరి చెరువులన్నీ నీటితో నిండిపోతాయి.' },
      { text: 'నానమ్మ ప్రతి రాత్రి మాకు రాజు రాణి కథలు చెబుతుంది.' },
      { text: 'జాతరలో మేము రంగుల రాట్నం ఎక్కి జిలేబీలు తిన్నాము.' },
      { text: 'ఆగస్టు పదిహేను నాడు మా బడిలో జెండా ఎగురవేస్తారు.' },
      { text: 'నిజాయితీతో కష్టపడితే ప్రతి పని విజయవంతం అవుతుంది.' },
    ] },
  },
};

// Ten sample students. Each has one earlier check (marked `sample`) so the
// dashboard has data on first launch.
const past = (passageId, wcpm, accuracy, answerCorrect, level) => ({
  id: `sample-${passageId}`, date: '2026-10-15', passageId, wcpm, accuracy, answerCorrect, level, sample: true,
});

export const SAMPLE_STUDENTS = [
  { id: 's01', name: 'Aarav Kumar', grade: 1, language: 'hi', level: 'Letter', history: [past('hi-1', 6, 35, false, 'Letter')] },
  { id: 's02', name: 'Lakshmi Reddy', grade: 3, language: 'te', level: 'Paragraph', history: [past('te-3', 28, 82, true, 'Paragraph')] },
  { id: 's03', name: 'Priya Sharma', grade: 5, language: 'hi', level: 'Story', history: [past('hi-5', 78, 96, true, 'Story')] },
  { id: 's04', name: 'Ravi Teja', grade: 2, language: 'te', level: 'Word', history: [past('te-2', 12, 55, false, 'Word')] },
  { id: 's05', name: 'Fatima Begum', grade: 4, language: 'en', level: 'Paragraph', history: [past('en-4', 41, 85, false, 'Paragraph')] },
  { id: 's06', name: 'Arjun Naidu', grade: 1, language: 'te', level: 'Beginner', history: [past('te-1', 0, 0, false, 'Beginner')] },
  { id: 's07', name: 'Sneha Yadav', grade: 3, language: 'hi', level: 'Word', history: [past('hi-3', 15, 58, false, 'Word')] },
  { id: 's08', name: 'Kiran Rao', grade: 5, language: 'en', level: 'Story', history: [past('en-5', 92, 97, true, 'Story')] },
  { id: 's09', name: 'Meena Kumari', grade: 2, language: 'hi', level: 'Letter', history: [past('hi-2', 4, 30, false, 'Letter')] },
  { id: 's10', name: 'Sai Charan', grade: 4, language: 'te', level: 'Story', history: [past('te-4', 48, 93, true, 'Story')] },
];

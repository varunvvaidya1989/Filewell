/**
 * Fixed text that website visitors and WhatsApp customers see, in English and 8 Indian
 * languages. Used on both server and client, so no "server-only" here.
 *
 * Placeholders: {name} = character name, {brand} = business name, {n} = a number.
 * Translations were written to be gender-neutral where the grammar allows; have a native
 * speaker review a language before relying on it with customers.
 */

export const WIDGET_LOCALES = {
  en: { label: "English", native: "English" },
  hi: { label: "Hindi", native: "हिन्दी" },
  mr: { label: "Marathi", native: "मराठी" },
  bn: { label: "Bengali", native: "বাংলা" },
  ta: { label: "Tamil", native: "தமிழ்" },
  te: { label: "Telugu", native: "తెలుగు" },
  kn: { label: "Kannada", native: "ಕನ್ನಡ" },
  gu: { label: "Gujarati", native: "ગુજરાતી" },
  ml: { label: "Malayalam", native: "മലയാളം" },
} as const;

export type Locale = keyof typeof WIDGET_LOCALES;
export const LOCALES = Object.keys(WIDGET_LOCALES) as Locale[];
/** Languages other than English, i.e. the ones a welcome message is translated into. */
export const TRANSLATED_LOCALES = LOCALES.filter((l) => l !== "en") as Exclude<Locale, "en">[];

const en = {
  // Website launcher (embed.js)
  teaser: "Hi, I'm {name}, {brand}'s AI assistant 👋 Ask me anything!",
  openChat: "Open chat",
  chatWith: "Chat with {name}",
  dismiss: "Dismiss",
  chatFrameTitle: "Chat",
  // Widget header and footer
  newConversation: "New conversation",
  startNew: "Start a new conversation",
  whatsapp: "Chat with {name} on WhatsApp",
  aiAssistant: "AI assistant",
  poweredBy: "AI assistant · Powered by Filewell",
  unavailable: "This assistant isn't available right now.",
  // Chat box
  placeholder: "Message {name}…",
  messageLabel: "Message",
  send: "Send",
  stop: "Stop generating",
  typing: "{name} is typing…",
  typingLabel: "Typing",
  sources: "Sources ({n})",
  connectionLost: "Connection lost. Please try again.",
  // Server messages
  tooMany: "Too many messages — please wait a minute.",
  tempUnavailable: "This assistant is temporarily unavailable. Please try again later.",
  cantHelp: "Sorry — I can't help with that request.",
  stopped: "(Response stopped.)",
  truncated: "(Response truncated.)",
  cantAnswerNow: "Sorry, I can't answer right now. Please try again a little later.",
  // WhatsApp
  waUnavailable: "Sorry, this assistant isn't available on WhatsApp right now.",
  waTextOnly: "I can only read text messages for now. Please type your question and {name} will help! 🙂",
  // Guardrails (refusals)
  offTopic: "Sorry, I can only help with questions about {brand}. Is there anything about our services I can help you with?",
  notAllowed: "Sorry, I can't help with that. I'm happy to answer questions about {brand}.",
  unsure: "I'm not sure about that, and I don't want to give you wrong information. Please contact {brand} directly to confirm.",
  // WhatsApp hand-off
  handoffAck: "Sure! I've asked the {brand} team to join this chat. Someone will reply here as soon as they can.",
  // Installable app and share kit
  installApp: "Install app",
  installIos: "To install this app, tap Share, then “Add to Home Screen”.",
  offline: "You're offline. Check your internet connection and try again.",
  scanToChat: "Scan to chat with {name}",
  posterSub: "Ask {brand} anything, any time — on your phone, in your language.",
};

export type WidgetKey = keyof typeof en;
export type WidgetStrings = Record<WidgetKey, string>;

const STRINGS: Record<Locale, WidgetStrings> = {
  en,
  hi: {
    teaser: "नमस्ते, मैं {name} हूँ — {brand} की ओर से AI सहायक 👋 कुछ भी पूछिए!",
    openChat: "चैट खोलें",
    chatWith: "{name} से चैट करें",
    dismiss: "बंद करें",
    chatFrameTitle: "चैट",
    newConversation: "नई बातचीत",
    startNew: "नई बातचीत शुरू करें",
    whatsapp: "{name} से WhatsApp पर चैट करें",
    aiAssistant: "AI सहायक",
    poweredBy: "AI सहायक · Filewell द्वारा संचालित",
    unavailable: "यह सहायक अभी उपलब्ध नहीं है।",
    placeholder: "{name} को संदेश भेजें…",
    messageLabel: "संदेश",
    send: "भेजें",
    stop: "जवाब रोकें",
    typing: "{name} लिख रहे हैं…",
    typingLabel: "लिखा जा रहा है",
    sources: "स्रोत ({n})",
    connectionLost: "कनेक्शन टूट गया। कृपया फिर से कोशिश करें।",
    tooMany: "बहुत ज़्यादा संदेश — कृपया एक मिनट रुकें।",
    tempUnavailable: "यह सहायक कुछ समय के लिए उपलब्ध नहीं है। कृपया बाद में फिर कोशिश करें।",
    cantHelp: "माफ़ कीजिए — इस अनुरोध में मदद नहीं की जा सकती।",
    stopped: "(जवाब रोक दिया गया।)",
    truncated: "(जवाब अधूरा रह गया।)",
    cantAnswerNow: "माफ़ कीजिए, अभी जवाब नहीं दिया जा सकता। कृपया थोड़ी देर बाद फिर कोशिश करें।",
    waUnavailable: "माफ़ कीजिए, यह सहायक अभी WhatsApp पर उपलब्ध नहीं है।",
    waTextOnly: "अभी केवल टेक्स्ट संदेश पढ़े जा सकते हैं। कृपया अपना सवाल लिखकर भेजें, {name} आपकी मदद करेंगे! 🙂",
    offTopic: "माफ़ कीजिए, यहाँ केवल {brand} से जुड़े सवालों में मदद की जा सकती है। क्या हमारी सेवाओं के बारे में कुछ जानना चाहेंगे?",
    notAllowed: "माफ़ कीजिए, इसमें मदद नहीं की जा सकती। {brand} से जुड़े किसी भी सवाल का जवाब देने में खुशी होगी।",
    unsure: "इस बारे में पक्की जानकारी नहीं है, और गलत जानकारी देना ठीक नहीं होगा। कृपया पुष्टि के लिए सीधे {brand} से संपर्क करें।",
    handoffAck: "ज़रूर! {brand} की टीम को इस चैट में जुड़ने के लिए कह दिया गया है। जल्द ही कोई यहाँ जवाब देगा।",
    installApp: "ऐप इंस्टॉल करें",
    installIos: "यह ऐप इंस्टॉल करने के लिए Share पर टैप करें, फिर “Add to Home Screen” चुनें।",
    offline: "आप ऑफ़लाइन हैं। अपना इंटरनेट कनेक्शन जाँचें और फिर कोशिश करें।",
    scanToChat: "{name} से चैट करने के लिए स्कैन करें",
    posterSub: "{brand} से कुछ भी पूछिए, कभी भी — अपने फ़ोन पर, अपनी भाषा में।",
  },
  mr: {
    teaser: "नमस्कार, मी {name} — {brand} कडून AI सहाय्यक 👋 काहीही विचारा!",
    openChat: "चॅट उघडा",
    chatWith: "{name} शी चॅट करा",
    dismiss: "बंद करा",
    chatFrameTitle: "चॅट",
    newConversation: "नवीन संवाद",
    startNew: "नवीन संवाद सुरू करा",
    whatsapp: "{name} शी WhatsApp वर चॅट करा",
    aiAssistant: "AI सहाय्यक",
    poweredBy: "AI सहाय्यक · Filewell द्वारे",
    unavailable: "हा सहाय्यक सध्या उपलब्ध नाही.",
    placeholder: "{name} ला संदेश पाठवा…",
    messageLabel: "संदेश",
    send: "पाठवा",
    stop: "उत्तर थांबवा",
    typing: "{name} लिहित आहे…",
    typingLabel: "लिहित आहे",
    sources: "स्रोत ({n})",
    connectionLost: "कनेक्शन तुटले. कृपया पुन्हा प्रयत्न करा.",
    tooMany: "खूप जास्त संदेश — कृपया एक मिनिट थांबा.",
    tempUnavailable: "हा सहाय्यक तात्पुरता उपलब्ध नाही. कृपया नंतर पुन्हा प्रयत्न करा.",
    cantHelp: "माफ करा — या विनंतीत मदत करता येणार नाही.",
    stopped: "(उत्तर थांबवले.)",
    truncated: "(उत्तर अपूर्ण राहिले.)",
    cantAnswerNow: "माफ करा, सध्या उत्तर देता येत नाही. कृपया थोड्या वेळाने पुन्हा प्रयत्न करा.",
    waUnavailable: "माफ करा, हा सहाय्यक सध्या WhatsApp वर उपलब्ध नाही.",
    waTextOnly: "सध्या फक्त मजकूर संदेश वाचता येतात. कृपया तुमचा प्रश्न टाइप करा, {name} तुम्हाला मदत करेल! 🙂",
    offTopic: "माफ करा, इथे फक्त {brand} संबंधित प्रश्नांसाठी मदत करता येते. आमच्या सेवांबद्दल काही जाणून घ्यायचे आहे का?",
    notAllowed: "माफ करा, यात मदत करता येणार नाही. {brand} संबंधित कोणत्याही प्रश्नाचे उत्तर द्यायला आनंद होईल.",
    unsure: "याबद्दल नक्की माहिती नाही, आणि चुकीची माहिती देणे योग्य नाही. खात्री करण्यासाठी कृपया थेट {brand} शी संपर्क साधा.",
    handoffAck: "नक्कीच! {brand} च्या टीमला या चॅटमध्ये सामील होण्यास सांगितले आहे. लवकरच कोणीतरी इथे उत्तर देईल.",
    installApp: "ॲप इंस्टॉल करा",
    installIos: "हे ॲप इंस्टॉल करण्यासाठी Share वर टॅप करा, मग “Add to Home Screen” निवडा.",
    offline: "तुम्ही ऑफलाइन आहात. इंटरनेट कनेक्शन तपासा आणि पुन्हा प्रयत्न करा.",
    scanToChat: "{name} शी चॅट करण्यासाठी स्कॅन करा",
    posterSub: "{brand} ला काहीही विचारा, कधीही — तुमच्या फोनवर, तुमच्या भाषेत.",
  },
  bn: {
    teaser: "নমস্কার, আমি {name}, {brand}-এর AI সহকারী 👋 যা খুশি জিজ্ঞেস করুন!",
    openChat: "চ্যাট খুলুন",
    chatWith: "{name}-এর সাথে চ্যাট করুন",
    dismiss: "বন্ধ করুন",
    chatFrameTitle: "চ্যাট",
    newConversation: "নতুন কথোপকথন",
    startNew: "নতুন কথোপকথন শুরু করুন",
    whatsapp: "WhatsApp-এ {name}-এর সাথে চ্যাট করুন",
    aiAssistant: "AI সহকারী",
    poweredBy: "AI সহকারী · Filewell দ্বারা চালিত",
    unavailable: "এই সহকারী এখন উপলব্ধ নেই।",
    placeholder: "{name}-কে বার্তা পাঠান…",
    messageLabel: "বার্তা",
    send: "পাঠান",
    stop: "উত্তর থামান",
    typing: "{name} লিখছে…",
    typingLabel: "লিখছে",
    sources: "উৎস ({n})",
    connectionLost: "সংযোগ বিচ্ছিন্ন হয়েছে। আবার চেষ্টা করুন।",
    tooMany: "অনেক বেশি বার্তা — অনুগ্রহ করে এক মিনিট অপেক্ষা করুন।",
    tempUnavailable: "এই সহকারী সাময়িকভাবে উপলব্ধ নেই। পরে আবার চেষ্টা করুন।",
    cantHelp: "দুঃখিত — এই অনুরোধে সাহায্য করা সম্ভব নয়।",
    stopped: "(উত্তর থামানো হয়েছে।)",
    truncated: "(উত্তর অসম্পূর্ণ রয়ে গেছে।)",
    cantAnswerNow: "দুঃখিত, এখন উত্তর দেওয়া যাচ্ছে না। একটু পরে আবার চেষ্টা করুন।",
    waUnavailable: "দুঃখিত, এই সহকারী এখন WhatsApp-এ উপলব্ধ নেই।",
    waTextOnly: "এখন শুধু টেক্সট বার্তা পড়া যায়। আপনার প্রশ্ন লিখে পাঠান, {name} সাহায্য করবে! 🙂",
    offTopic: "দুঃখিত, এখানে শুধু {brand} সম্পর্কিত প্রশ্নে সাহায্য করা যায়। আমাদের পরিষেবা নিয়ে কিছু জানতে চান?",
    notAllowed: "দুঃখিত, এতে সাহায্য করা সম্ভব নয়। {brand} সম্পর্কে যেকোনো প্রশ্নের উত্তর দিতে পেরে খুশি হব।",
    unsure: "এ বিষয়ে নিশ্চিত তথ্য নেই, আর ভুল তথ্য দিতে চাই না। নিশ্চিত হতে অনুগ্রহ করে সরাসরি {brand}-এর সাথে যোগাযোগ করুন।",
    handoffAck: "অবশ্যই! {brand}-এর টিমকে এই চ্যাটে যোগ দিতে বলা হয়েছে। খুব শীঘ্রই কেউ এখানে উত্তর দেবেন।",
    installApp: "অ্যাপ ইনস্টল করুন",
    installIos: "এই অ্যাপটি ইনস্টল করতে Share-এ ট্যাপ করুন, তারপর “Add to Home Screen” বেছে নিন।",
    offline: "আপনি অফলাইনে আছেন। ইন্টারনেট সংযোগ দেখে আবার চেষ্টা করুন।",
    scanToChat: "{name}-এর সাথে চ্যাট করতে স্ক্যান করুন",
    posterSub: "{brand}-কে যা খুশি জিজ্ঞেস করুন, যেকোনো সময় — আপনার ফোনে, আপনার ভাষায়।",
  },
  ta: {
    teaser: "வணக்கம், நான் {name}, {brand} இன் AI உதவியாளர் 👋 எதையும் கேளுங்கள்!",
    openChat: "அரட்டையைத் திறக்கவும்",
    chatWith: "{name} உடன் அரட்டையடிக்கவும்",
    dismiss: "மூடவும்",
    chatFrameTitle: "அரட்டை",
    newConversation: "புதிய உரையாடல்",
    startNew: "புதிய உரையாடலைத் தொடங்கவும்",
    whatsapp: "WhatsApp-இல் {name} உடன் அரட்டையடிக்கவும்",
    aiAssistant: "AI உதவியாளர்",
    poweredBy: "AI உதவியாளர் · Filewell மூலம் இயக்கப்படுகிறது",
    unavailable: "இந்த உதவியாளர் இப்போது கிடைக்கவில்லை.",
    placeholder: "{name} க்கு செய்தி அனுப்பவும்…",
    messageLabel: "செய்தி",
    send: "அனுப்பவும்",
    stop: "பதிலை நிறுத்தவும்",
    typing: "{name} தட்டச்சு செய்கிறார்…",
    typingLabel: "தட்டச்சு செய்கிறது",
    sources: "ஆதாரங்கள் ({n})",
    connectionLost: "இணைப்பு துண்டிக்கப்பட்டது. மீண்டும் முயற்சிக்கவும்.",
    tooMany: "அதிகமான செய்திகள் — ஒரு நிமிடம் காத்திருக்கவும்.",
    tempUnavailable: "இந்த உதவியாளர் தற்காலிகமாக கிடைக்கவில்லை. பிறகு மீண்டும் முயற்சிக்கவும்.",
    cantHelp: "மன்னிக்கவும் — இந்தக் கோரிக்கைக்கு உதவ முடியாது.",
    stopped: "(பதில் நிறுத்தப்பட்டது.)",
    truncated: "(பதில் முழுமையடையவில்லை.)",
    cantAnswerNow: "மன்னிக்கவும், இப்போது பதிலளிக்க முடியவில்லை. சிறிது நேரம் கழித்து மீண்டும் முயற்சிக்கவும்.",
    waUnavailable: "மன்னிக்கவும், இந்த உதவியாளர் இப்போது WhatsApp-இல் கிடைக்கவில்லை.",
    waTextOnly: "இப்போதைக்கு உரைச் செய்திகளை மட்டுமே படிக்க முடியும். உங்கள் கேள்வியைத் தட்டச்சு செய்யவும், {name} உதவுவார்! 🙂",
    offTopic: "மன்னிக்கவும், இங்கே {brand} தொடர்பான கேள்விகளுக்கு மட்டுமே உதவ முடியும். எங்கள் சேவைகள் பற்றி ஏதாவது தெரிந்துகொள்ள விரும்புகிறீர்களா?",
    notAllowed: "மன்னிக்கவும், இதற்கு உதவ முடியாது. {brand} பற்றிய எந்தக் கேள்விக்கும் பதிலளிக்க மகிழ்ச்சி.",
    unsure: "இதைப் பற்றி உறுதியான தகவல் இல்லை, தவறான தகவல் தர விரும்பவில்லை. உறுதிப்படுத்த நேரடியாக {brand}-ஐத் தொடர்பு கொள்ளவும்.",
    handoffAck: "நிச்சயமாக! இந்த உரையாடலில் சேர {brand} குழுவிடம் கூறப்பட்டுள்ளது. விரைவில் ஒருவர் இங்கே பதிலளிப்பார்.",
    installApp: "ஆப்பை நிறுவவும்",
    installIos: "இந்த ஆப்பை நிறுவ Share-ஐத் தட்டி, பின்னர் “Add to Home Screen” என்பதைத் தேர்ந்தெடுக்கவும்.",
    offline: "நீங்கள் ஆஃப்லைனில் உள்ளீர்கள். இணைய இணைப்பைச் சரிபார்த்து மீண்டும் முயற்சிக்கவும்.",
    scanToChat: "{name} உடன் அரட்டையடிக்க ஸ்கேன் செய்யவும்",
    posterSub: "{brand}-இடம் எதையும் எப்போது வேண்டுமானாலும் கேளுங்கள் — உங்கள் போனில், உங்கள் மொழியில்.",
  },
  te: {
    teaser: "నమస్తే, నేను {name} — {brand} తరఫున AI అసిస్టెంట్ 👋 ఏదైనా అడగండి!",
    openChat: "చాట్ తెరవండి",
    chatWith: "{name} తో చాట్ చేయండి",
    dismiss: "మూసివేయండి",
    chatFrameTitle: "చాట్",
    newConversation: "కొత్త సంభాషణ",
    startNew: "కొత్త సంభాషణ ప్రారంభించండి",
    whatsapp: "WhatsApp లో {name} తో చాట్ చేయండి",
    aiAssistant: "AI అసిస్టెంట్",
    poweredBy: "AI అసిస్టెంట్ · Filewell ద్వారా",
    unavailable: "ఈ అసిస్టెంట్ ప్రస్తుతం అందుబాటులో లేదు.",
    placeholder: "{name} కి సందేశం పంపండి…",
    messageLabel: "సందేశం",
    send: "పంపండి",
    stop: "సమాధానం ఆపండి",
    typing: "{name} టైప్ చేస్తున్నారు…",
    typingLabel: "టైప్ చేస్తున్నారు",
    sources: "మూలాలు ({n})",
    connectionLost: "కనెక్షన్ తెగిపోయింది. దయచేసి మళ్లీ ప్రయత్నించండి.",
    tooMany: "చాలా ఎక్కువ సందేశాలు — దయచేసి ఒక నిమిషం ఆగండి.",
    tempUnavailable: "ఈ అసిస్టెంట్ తాత్కాలికంగా అందుబాటులో లేదు. దయచేసి తర్వాత మళ్లీ ప్రయత్నించండి.",
    cantHelp: "క్షమించండి — ఈ అభ్యర్థనకు సహాయం చేయలేము.",
    stopped: "(సమాధానం ఆపివేయబడింది.)",
    truncated: "(సమాధానం అసంపూర్ణంగా ఉంది.)",
    cantAnswerNow: "క్షమించండి, ఇప్పుడు సమాధానం ఇవ్వలేము. కొంచెం సేపటి తర్వాత మళ్లీ ప్రయత్నించండి.",
    waUnavailable: "క్షమించండి, ఈ అసిస్టెంట్ ప్రస్తుతం WhatsApp లో అందుబాటులో లేదు.",
    waTextOnly: "ప్రస్తుతానికి టెక్స్ట్ సందేశాలను మాత్రమే చదవగలము. దయచేసి మీ ప్రశ్నను టైప్ చేయండి, {name} సహాయం చేస్తారు! 🙂",
    offTopic: "క్షమించండి, ఇక్కడ {brand} కి సంబంధించిన ప్రశ్నలకు మాత్రమే సహాయం చేయగలము. మా సేవల గురించి ఏమైనా తెలుసుకోవాలనుకుంటున్నారా?",
    notAllowed: "క్షమించండి, దీనికి సహాయం చేయలేము. {brand} గురించి ఏ ప్రశ్నకైనా సమాధానం ఇవ్వడానికి సంతోషిస్తాము.",
    unsure: "దీని గురించి ఖచ్చితమైన సమాచారం లేదు, తప్పు సమాచారం ఇవ్వడం సరికాదు. నిర్ధారించుకోవడానికి దయచేసి నేరుగా {brand} ని సంప్రదించండి.",
    handoffAck: "తప్పకుండా! ఈ చాట్‌లో చేరమని {brand} టీమ్‌కి తెలియజేశాము. త్వరలోనే ఎవరైనా ఇక్కడ సమాధానం ఇస్తారు.",
    installApp: "యాప్‌ను ఇన్‌స్టాల్ చేయండి",
    installIos: "ఈ యాప్‌ను ఇన్‌స్టాల్ చేయడానికి Share నొక్కి, ఆపై “Add to Home Screen” ఎంచుకోండి.",
    offline: "మీరు ఆఫ్‌లైన్‌లో ఉన్నారు. ఇంటర్నెట్ కనెక్షన్‌ను తనిఖీ చేసి మళ్లీ ప్రయత్నించండి.",
    scanToChat: "{name} తో చాట్ చేయడానికి స్కాన్ చేయండి",
    posterSub: "{brand} ని ఏదైనా, ఎప్పుడైనా అడగండి — మీ ఫోన్‌లో, మీ భాషలో.",
  },
  kn: {
    teaser: "ನಮಸ್ಕಾರ, ನಾನು {name}, {brand} ನ AI ಸಹಾಯಕ 👋 ಏನು ಬೇಕಾದರೂ ಕೇಳಿ!",
    openChat: "ಚಾಟ್ ತೆರೆಯಿರಿ",
    chatWith: "{name} ಜೊತೆ ಚಾಟ್ ಮಾಡಿ",
    dismiss: "ಮುಚ್ಚಿ",
    chatFrameTitle: "ಚಾಟ್",
    newConversation: "ಹೊಸ ಸಂಭಾಷಣೆ",
    startNew: "ಹೊಸ ಸಂಭಾಷಣೆ ಪ್ರಾರಂಭಿಸಿ",
    whatsapp: "WhatsApp ನಲ್ಲಿ {name} ಜೊತೆ ಚಾಟ್ ಮಾಡಿ",
    aiAssistant: "AI ಸಹಾಯಕ",
    poweredBy: "AI ಸಹಾಯಕ · Filewell ಮೂಲಕ",
    unavailable: "ಈ ಸಹಾಯಕ ಈಗ ಲಭ್ಯವಿಲ್ಲ.",
    placeholder: "{name} ಗೆ ಸಂದೇಶ ಕಳುಹಿಸಿ…",
    messageLabel: "ಸಂದೇಶ",
    send: "ಕಳುಹಿಸಿ",
    stop: "ಉತ್ತರ ನಿಲ್ಲಿಸಿ",
    typing: "{name} ಟೈಪ್ ಮಾಡುತ್ತಿದ್ದಾರೆ…",
    typingLabel: "ಟೈಪ್ ಮಾಡಲಾಗುತ್ತಿದೆ",
    sources: "ಮೂಲಗಳು ({n})",
    connectionLost: "ಸಂಪರ್ಕ ಕಡಿತಗೊಂಡಿದೆ. ದಯವಿಟ್ಟು ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.",
    tooMany: "ತುಂಬಾ ಸಂದೇಶಗಳು — ದಯವಿಟ್ಟು ಒಂದು ನಿಮಿಷ ಕಾಯಿರಿ.",
    tempUnavailable: "ಈ ಸಹಾಯಕ ತಾತ್ಕಾಲಿಕವಾಗಿ ಲಭ್ಯವಿಲ್ಲ. ದಯವಿಟ್ಟು ನಂತರ ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.",
    cantHelp: "ಕ್ಷಮಿಸಿ — ಈ ವಿನಂತಿಗೆ ಸಹಾಯ ಮಾಡಲು ಸಾಧ್ಯವಿಲ್ಲ.",
    stopped: "(ಉತ್ತರ ನಿಲ್ಲಿಸಲಾಗಿದೆ.)",
    truncated: "(ಉತ್ತರ ಅಪೂರ್ಣವಾಗಿದೆ.)",
    cantAnswerNow: "ಕ್ಷಮಿಸಿ, ಈಗ ಉತ್ತರಿಸಲು ಸಾಧ್ಯವಿಲ್ಲ. ಸ್ವಲ್ಪ ಸಮಯದ ನಂತರ ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.",
    waUnavailable: "ಕ್ಷಮಿಸಿ, ಈ ಸಹಾಯಕ ಈಗ WhatsApp ನಲ್ಲಿ ಲಭ್ಯವಿಲ್ಲ.",
    waTextOnly: "ಸದ್ಯಕ್ಕೆ ಪಠ್ಯ ಸಂದೇಶಗಳನ್ನು ಮಾತ್ರ ಓದಬಹುದು. ದಯವಿಟ್ಟು ನಿಮ್ಮ ಪ್ರಶ್ನೆಯನ್ನು ಟೈಪ್ ಮಾಡಿ, {name} ಸಹಾಯ ಮಾಡುತ್ತಾರೆ! 🙂",
    offTopic: "ಕ್ಷಮಿಸಿ, ಇಲ್ಲಿ {brand} ಗೆ ಸಂಬಂಧಿಸಿದ ಪ್ರಶ್ನೆಗಳಿಗೆ ಮಾತ್ರ ಸಹಾಯ ಮಾಡಬಹುದು. ನಮ್ಮ ಸೇವೆಗಳ ಬಗ್ಗೆ ಏನಾದರೂ ತಿಳಿಯಬೇಕೇ?",
    notAllowed: "ಕ್ಷಮಿಸಿ, ಇದಕ್ಕೆ ಸಹಾಯ ಮಾಡಲು ಸಾಧ್ಯವಿಲ್ಲ. {brand} ಬಗ್ಗೆ ಯಾವುದೇ ಪ್ರಶ್ನೆಗೆ ಉತ್ತರಿಸಲು ಸಂತೋಷ.",
    unsure: "ಇದರ ಬಗ್ಗೆ ಖಚಿತ ಮಾಹಿತಿ ಇಲ್ಲ, ತಪ್ಪು ಮಾಹಿತಿ ನೀಡುವುದು ಸರಿಯಲ್ಲ. ಖಚಿತಪಡಿಸಲು ದಯವಿಟ್ಟು ನೇರವಾಗಿ {brand} ಅನ್ನು ಸಂಪರ್ಕಿಸಿ.",
    handoffAck: "ಖಂಡಿತ! ಈ ಚಾಟ್‌ಗೆ ಸೇರಲು {brand} ತಂಡಕ್ಕೆ ತಿಳಿಸಲಾಗಿದೆ. ಶೀಘ್ರದಲ್ಲೇ ಯಾರಾದರೂ ಇಲ್ಲಿ ಉತ್ತರಿಸುತ್ತಾರೆ.",
    installApp: "ಆ್ಯಪ್ ಇನ್‌ಸ್ಟಾಲ್ ಮಾಡಿ",
    installIos: "ಈ ಆ್ಯಪ್ ಇನ್‌ಸ್ಟಾಲ್ ಮಾಡಲು Share ಒತ್ತಿ, ನಂತರ “Add to Home Screen” ಆಯ್ಕೆಮಾಡಿ.",
    offline: "ನೀವು ಆಫ್‌ಲೈನ್‌ನಲ್ಲಿದ್ದೀರಿ. ಇಂಟರ್ನೆಟ್ ಸಂಪರ್ಕವನ್ನು ಪರಿಶೀಲಿಸಿ ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.",
    scanToChat: "{name} ಜೊತೆ ಚಾಟ್ ಮಾಡಲು ಸ್ಕ್ಯಾನ್ ಮಾಡಿ",
    posterSub: "{brand} ಅನ್ನು ಏನು ಬೇಕಾದರೂ, ಯಾವಾಗ ಬೇಕಾದರೂ ಕೇಳಿ — ನಿಮ್ಮ ಫೋನ್‌ನಲ್ಲಿ, ನಿಮ್ಮ ಭಾಷೆಯಲ್ಲಿ.",
  },
  gu: {
    teaser: "નમસ્તે, હું {name} છું — {brand} તરફથી AI સહાયક 👋 કંઈ પણ પૂછો!",
    openChat: "ચેટ ખોલો",
    chatWith: "{name} સાથે ચેટ કરો",
    dismiss: "બંધ કરો",
    chatFrameTitle: "ચેટ",
    newConversation: "નવી વાતચીત",
    startNew: "નવી વાતચીત શરૂ કરો",
    whatsapp: "WhatsApp પર {name} સાથે ચેટ કરો",
    aiAssistant: "AI સહાયક",
    poweredBy: "AI સહાયક · Filewell દ્વારા સંચાલિત",
    unavailable: "આ સહાયક હાલમાં ઉપલબ્ધ નથી.",
    placeholder: "{name} ને સંદેશ મોકલો…",
    messageLabel: "સંદેશ",
    send: "મોકલો",
    stop: "જવાબ રોકો",
    typing: "{name} લખી રહ્યા છે…",
    typingLabel: "લખાઈ રહ્યું છે",
    sources: "સ્રોત ({n})",
    connectionLost: "કનેક્શન તૂટી ગયું. કૃપા કરીને ફરી પ્રયાસ કરો.",
    tooMany: "ખૂબ વધુ સંદેશા — કૃપા કરીને એક મિનિટ રાહ જુઓ.",
    tempUnavailable: "આ સહાયક થોડા સમય માટે ઉપલબ્ધ નથી. કૃપા કરીને પછીથી ફરી પ્રયાસ કરો.",
    cantHelp: "માફ કરશો — આ વિનંતીમાં મદદ કરી શકાય તેમ નથી.",
    stopped: "(જવાબ રોકી દેવાયો.)",
    truncated: "(જવાબ અધૂરો રહ્યો.)",
    cantAnswerNow: "માફ કરશો, હમણાં જવાબ આપી શકાતો નથી. થોડી વાર પછી ફરી પ્રયાસ કરો.",
    waUnavailable: "માફ કરશો, આ સહાયક હાલમાં WhatsApp પર ઉપલબ્ધ નથી.",
    waTextOnly: "હાલમાં ફક્ત ટેક્સ્ટ સંદેશા વાંચી શકાય છે. કૃપા કરીને તમારો પ્રશ્ન લખો, {name} મદદ કરશે! 🙂",
    offTopic: "માફ કરશો, અહીં ફક્ત {brand} સંબંધિત પ્રશ્નોમાં મદદ કરી શકાય છે. અમારી સેવાઓ વિશે કંઈ જાણવું છે?",
    notAllowed: "માફ કરશો, આમાં મદદ કરી શકાય તેમ નથી. {brand} વિશેના કોઈપણ પ્રશ્નનો જવાબ આપવામાં આનંદ થશે.",
    unsure: "આ વિશે ચોક્કસ માહિતી નથી, અને ખોટી માહિતી આપવી યોગ્ય નથી. ખાતરી કરવા કૃપા કરીને સીધો {brand} નો સંપર્ક કરો.",
    handoffAck: "ચોક્કસ! {brand} ની ટીમને આ ચેટમાં જોડાવા કહેવામાં આવ્યું છે. ટૂંક સમયમાં કોઈ અહીં જવાબ આપશે.",
    installApp: "ઍપ ઇન્સ્ટોલ કરો",
    installIos: "આ ઍપ ઇન્સ્ટોલ કરવા Share પર ટૅપ કરો, પછી “Add to Home Screen” પસંદ કરો.",
    offline: "તમે ઑફલાઇન છો. ઇન્ટરનેટ કનેક્શન તપાસો અને ફરી પ્રયાસ કરો.",
    scanToChat: "{name} સાથે ચેટ કરવા સ્કેન કરો",
    posterSub: "{brand} ને કંઈ પણ, ક્યારેય પણ પૂછો — તમારા ફોન પર, તમારી ભાષામાં.",
  },
  ml: {
    teaser: "നമസ്കാരം, ഞാൻ {name}, {brand}-ന്റെ AI സഹായി 👋 എന്തും ചോദിക്കൂ!",
    openChat: "ചാറ്റ് തുറക്കുക",
    chatWith: "{name}-മായി ചാറ്റ് ചെയ്യുക",
    dismiss: "അടയ്ക്കുക",
    chatFrameTitle: "ചാറ്റ്",
    newConversation: "പുതിയ സംഭാഷണം",
    startNew: "പുതിയ സംഭാഷണം ആരംഭിക്കുക",
    whatsapp: "WhatsApp-ൽ {name}-മായി ചാറ്റ് ചെയ്യുക",
    aiAssistant: "AI സഹായി",
    poweredBy: "AI സഹായി · Filewell നൽകുന്നത്",
    unavailable: "ഈ സഹായി ഇപ്പോൾ ലഭ്യമല്ല.",
    placeholder: "{name}-ന് സന്ദേശം അയയ്ക്കുക…",
    messageLabel: "സന്ദേശം",
    send: "അയയ്ക്കുക",
    stop: "മറുപടി നിർത്തുക",
    typing: "{name} ടൈപ്പ് ചെയ്യുന്നു…",
    typingLabel: "ടൈപ്പ് ചെയ്യുന്നു",
    sources: "ഉറവിടങ്ങൾ ({n})",
    connectionLost: "കണക്ഷൻ നഷ്ടപ്പെട്ടു. വീണ്ടും ശ്രമിക്കുക.",
    tooMany: "വളരെയധികം സന്ദേശങ്ങൾ — ദയവായി ഒരു മിനിറ്റ് കാത്തിരിക്കുക.",
    tempUnavailable: "ഈ സഹായി താൽക്കാലികമായി ലഭ്യമല്ല. പിന്നീട് വീണ്ടും ശ്രമിക്കുക.",
    cantHelp: "ക്ഷമിക്കണം — ഈ അഭ്യർത്ഥനയിൽ സഹായിക്കാൻ കഴിയില്ല.",
    stopped: "(മറുപടി നിർത്തി.)",
    truncated: "(മറുപടി പൂർത്തിയായില്ല.)",
    cantAnswerNow: "ക്ഷമിക്കണം, ഇപ്പോൾ മറുപടി നൽകാൻ കഴിയുന്നില്ല. കുറച്ച് കഴിഞ്ഞ് വീണ്ടും ശ്രമിക്കുക.",
    waUnavailable: "ക്ഷമിക്കണം, ഈ സഹായി ഇപ്പോൾ WhatsApp-ൽ ലഭ്യമല്ല.",
    waTextOnly: "ഇപ്പോൾ ടെക്സ്റ്റ് സന്ദേശങ്ങൾ മാത്രമേ വായിക്കാൻ കഴിയൂ. നിങ്ങളുടെ ചോദ്യം ടൈപ്പ് ചെയ്യൂ, {name} സഹായിക്കും! 🙂",
    offTopic: "ക്ഷമിക്കണം, ഇവിടെ {brand}-നെക്കുറിച്ചുള്ള ചോദ്യങ്ങൾക്ക് മാത്രമേ സഹായിക്കാൻ കഴിയൂ. ഞങ്ങളുടെ സേവനങ്ങളെക്കുറിച്ച് എന്തെങ്കിലും അറിയണോ?",
    notAllowed: "ക്ഷമിക്കണം, ഇതിന് സഹായിക്കാൻ കഴിയില്ല. {brand}-നെക്കുറിച്ചുള്ള ഏത് ചോദ്യത്തിനും മറുപടി നൽകാൻ സന്തോഷമേയുള്ളൂ.",
    unsure: "ഇതിനെക്കുറിച്ച് ഉറപ്പായ വിവരമില്ല, തെറ്റായ വിവരം നൽകുന്നത് ശരിയല്ല. ഉറപ്പാക്കാൻ ദയവായി {brand}-നെ നേരിട്ട് ബന്ധപ്പെടുക.",
    handoffAck: "തീർച്ചയായും! ഈ ചാറ്റിൽ ചേരാൻ {brand} ടീമിനോട് പറഞ്ഞിട്ടുണ്ട്. ഉടൻ തന്നെ ആരെങ്കിലും ഇവിടെ മറുപടി നൽകും.",
    installApp: "ആപ്പ് ഇൻസ്റ്റാൾ ചെയ്യുക",
    installIos: "ഈ ആപ്പ് ഇൻസ്റ്റാൾ ചെയ്യാൻ Share ടാപ്പ് ചെയ്ത്, തുടർന്ന് “Add to Home Screen” തിരഞ്ഞെടുക്കുക.",
    offline: "നിങ്ങൾ ഓഫ്‌ലൈനാണ്. ഇന്റർനെറ്റ് കണക്ഷൻ പരിശോധിച്ച് വീണ്ടും ശ്രമിക്കുക.",
    scanToChat: "{name}-മായി ചാറ്റ് ചെയ്യാൻ സ്കാൻ ചെയ്യുക",
    posterSub: "{brand}-നോട് എന്തും എപ്പോഴും ചോദിക്കൂ — നിങ്ങളുടെ ഫോണിൽ, നിങ്ങളുടെ ഭാഷയിൽ.",
  },
};

export const isLocale = (v: unknown): v is Locale => typeof v === "string" && v in WIDGET_LOCALES;

export function widgetStrings(locale: Locale): WidgetStrings {
  return STRINGS[locale] || en;
}

/** Fills {placeholders}. Unknown placeholders are left as they are. */
export function fmt(s: string, vars: Record<string, string | number> = {}): string {
  return s.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m));
}

export function t(locale: Locale, key: WidgetKey, vars?: Record<string, string | number>): string {
  return fmt(widgetStrings(locale)[key], vars);
}

/**
 * Picks the language to show. A fixed assistant setting wins; with "auto", the first
 * supported language in the visitor's list (Accept-Language header or navigator.languages,
 * e.g. "hi-IN,hi;q=0.9,en;q=0.8") is used, falling back to English.
 */
export function resolveLocale(setting: string | null | undefined, preferred: string | null | undefined): Locale {
  if (setting && setting !== "auto" && isLocale(setting)) return setting;
  for (const part of (preferred || "").split(",")) {
    const base = part.split(";")[0].trim().toLowerCase().split("-")[0];
    if (isLocale(base)) return base;
  }
  return "en";
}

/** Unicode ranges for each script; Devanagari covers Hindi and Marathi, so it maps to Hindi. */
const SCRIPTS: [RegExp, Locale][] = [
  [/[ऀ-ॿ]/, "hi"],
  [/[ঀ-৿]/, "bn"],
  [/[઀-૿]/, "gu"],
  [/[஀-௿]/, "ta"],
  [/[ఀ-౿]/, "te"],
  [/[ಀ-೿]/, "kn"],
  [/[ഀ-ൿ]/, "ml"],
];

/** Guesses the language of a message from its script (for WhatsApp, where there's no browser). */
export function localeFromText(text: string): Locale | null {
  for (const [re, locale] of SCRIPTS) if (re.test(text)) return locale;
  return null;
}

/** The welcome message in the visitor's language, falling back to the original. */
export function welcomeFor(original: string, translationsJson: string | null | undefined, locale: Locale): string {
  if (locale === "en") return original;
  try {
    const map = JSON.parse(translationsJson || "{}") as Record<string, unknown>;
    const v = map[locale];
    return typeof v === "string" && v.trim() ? v : original;
  } catch {
    return original;
  }
}

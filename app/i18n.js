/**
 * app/i18n.js — the COMPLETE copy deck (docs/03 §7, §8, §10, §11, §12.3, §13 + docs/03a §9/§10) and formatting.
 *
 *   setLang('ar'|'en') · setGender('m'|'f'|null)   ← له / لها only changes grammar (+ the default catalogue filter)
 *   t(key, vars)      → plain text (Western digits, ICU plurals, **bold** markers stripped)
 *   tHTML(key, vars)  → escaped HTML: numbers isolated in <bdi dir="ltr">, **x** → <b>x</b>, {html} vars raw
 *   tNode(key, vars)  → DocumentFragment of tHTML (browser only)
 *   i18n attributes: el.dataset.i18n = key (+ data-i18n-vars JSON, data-i18n-aria) → refreshI18n(root)
 *   fmt: mm(v) · range(a,b) · cm(v) · price(amount) · signed(v) · num(v)
 *
 * Each entry is [AR, AR(f), EN]. AR(f) === null means "= AR". Keys marked NEW are additions to 03/03a
 * (documented in docs/04-ui-contract.md §9). Placeholders {…} are only ever filled from engine / catalogue values.
 * Pure module except refreshI18n/tNode/applyDocumentLang, which no-op outside a browser.
 */

/* eslint-disable max-len */
export const STRINGS = Object.freeze({
  // ── §7.0 Global chrome ───────────────────────────────────────────────────────────────────────
  'chrome.tally': ['الكاميرا شغّالة', null, 'Camera on'],
  'chrome.tally.off': ['الكاميرا طافية', null, 'Camera off'],
  'chrome.uploaded': ['صور مرفوعة: {n} · التحليل على جوالك', null, 'Photos uploaded: {n} · analysed on your phone'],
  'chrome.lang': ['English', null, 'عربي'],
  'chrome.sound.on': ['صوت الصالون: شغّال', null, 'Salon sound: on'],
  'chrome.sound.off': ['صوت الصالون: طافي', null, 'Salon sound: off'],
  'chrome.back': ['رجوع', null, 'Back'],

  // ── S0 · Entry ───────────────────────────────────────────────────────────────────────────────
  's0.pill': ['جرّبها على وجهك', null, 'Try it on your face'],
  's0.home.title': ['وش النظارة المفصّلة على وجهك؟', null, 'Which frame was cut for your face?'],
  's0.home.sub': ['بروفة 30 ثانية، وتطلع لك ثلاث نظارات على مقاسك.', null, 'A 30-second fitting. Three frames in your size.'],
  's0.home.cta': ['ابدأ البروفة', 'ابدئي البروفة', 'Begin the Fitting'],

  // ── S1 · Intro ───────────────────────────────────────────────────────────────────────────────
  's1.title': ['بروفة نظارتك', null, 'The Fitting'],
  's1.surtitle': ['The Fitting', null, 'البروفة'],
  's1.body': ['30 ثانية قدّام الكاميرا، ونفصّل لك ثلاث نظارات على مقاس وجهك.', null, '30 seconds on camera. Three frames, cut to your face.'],
  's1.for': ['البروفة لـ', null, 'Fitting for'],
  's1.for.him': ['له', null, 'Him'],
  's1.for.her': ['لها', null, 'Her'],
  's1.for.all': ['للكل', null, 'Everyone'],                                       // NEW (docs/05 X-01: a required three-way choice)
  's1.type': ['تدوّر على', 'تدوّرين على', 'Looking for'],                          // NEW (required, round 2 → prefs.type)
  's1.type.optical': ['طبية', null, 'Optical'],
  's1.type.sun': ['شمسية', null, 'Sun'],
  's1.type.both': ['الاثنين', null, 'Both'],                                       // → prefs.type 'any'
  // NEW (CTA disabled hints): exactly what is still missing
  's1.need': ['اختر لمن البروفة: له، لها أو للكل — منها نضبط المقاس والمجموعة', null, 'Choose who it’s for first: it sets the sizing and the collection'],
  's1.need.type': ['اختر وش تدوّر عليه: طبية، شمسية أو الاثنين — عشان نختار لك من المجموعة الصح', 'اختاري وش تدوّرين عليه: طبية، شمسية أو الاثنين — عشان نختار لك من المجموعة الصح', 'Choose optical, sun or both, so we match you from the right collection'],
  's1.need.both': ['اختر لمن البروفة ووش تدوّر عليه — منها نضبط المقاس والمجموعة', null, 'Choose who it’s for and what you’re looking for: they set the sizing and the collection'],
  's1.cta': ['ابدأ البروفة', 'ابدئي البروفة', 'Begin'],
  's1.nocam': ['أفضّل بدون كاميرا', null, "I'd skip the camera"],
  's1.how': ['كيف تشتغل؟', null, 'How it works'],
  's1.footer': ['كل شي يصير داخل جوالك', null, 'Everything happens on your phone'],
  's1.how.1': ['**نشوفك:** الكاميرا تلقط ملامح وجهك، على جوالك.', null, '**Seen:** the camera reads your features, on your phone.'],
  's1.how.2': ['**نقيسك:** عيونك في الـO، وقزحية عينك هي مسطرتنا.', null, '**Measured:** your eyes in the O\'s, your iris as our ruler.'],
  's1.how.3': ['**نختار لك:** ثلاث نظارات على مقاسك، تلبسها مباشرة على وجهك.', '**نختار لك:** ثلاث نظارات على مقاسك، تلبسينها مباشرة على وجهك.', '**Matched:** three frames in your size, worn live on your face.'],
  's1.how.ok': ['تمام', null, 'Got it'],
  's1.how.lessMotion': ['حركة أقل', null, 'Less motion'],                       // NEW (03 §12.1 switch label)
  's1.how.voice': ['إرشاد صوتي', null, 'Voice guidance'],                     // NEW (03 §12.1 optional toggle)
  's1.ret.title': ['هلا فيك من جديد', null, 'Welcome back'],
  's1.ret.body': ['عندك مقاس محفوظ من بروفة سابقة.', null, 'You have a saved size from your last fitting.'],
  's1.ret.see': ['شوف ثلاثيّتك', 'شوفي ثلاثيّتك', 'See your Triple O'],
  's1.ret.new': ['بروفة جديدة', null, 'New fitting'],
  's1.friend': ['اللي أرسل لك طلع «{persona}»… وأنت؟', 'اللي أرسل لك طلع «{persona}»… وأنتِ؟', 'Whoever sent this is {persona}. What about you?'],

  // ── S2 · Privacy & permission ────────────────────────────────────────────────────────────────
  's2.title': ['وجهك يبقى عندك', null, 'Your face stays with you'],
  's2.b1': ['ما نحفظ ولا صورة', null, "We don't save a single photo"],
  's2.b2': ['ما نرفع شي — نحمّل أداة القياس بس، والتحليل كله على جوالك', null, 'We download the measuring tool and upload nothing. All analysis runs on your phone.'],   // X-04: literally true
  's2.b3': ['تقدر توقّف الكاميرا بأي لحظة', 'تقدرين توقّفين الكاميرا بأي لحظة', 'You can stop the camera any time'],
  's2.legal': ['مقاسات الوجه بيانات حساسة حسب نظام حماية البيانات الشخصية، وعشان كذا تبقى في جهازك وما تنرسل لأحد، إلا لو اخترت ترفق مقاسك مع طلبك.',
    'مقاسات الوجه بيانات حساسة حسب نظام حماية البيانات الشخصية، وعشان كذا تبقى في جهازك وما تنرسل لأحد، إلا لو اخترتِ ترفقين مقاسك مع طلبك.',
    'Face measurements are sensitive personal data under Saudi PDPL, so they stay on your device and are never sent anywhere, unless you choose to attach your size to an order.'],
  's2.policy': ['سياسة الخصوصية', null, 'Privacy policy'],
  's2.cta': ['افتح الكاميرا', 'افتحي الكاميرا', 'Open camera'],
  's2.hint': ['بيسألك الجوال عن إذن الكاميرا، اختر «السماح».', 'بيسألك الجوال عن إذن الكاميرا، اختاري «السماح».', 'Your phone will ask for camera access. Tap “Allow”.'],
  's2.pending': ['ننتظر إذنك…', null, 'Waiting for your OK…'],
  's2.nocam': ['أفضّل بدون كاميرا', null, "I'd rather skip the camera"],
  // NEW (docs/05 X-01): two one-tap confirmations BEFORE the camera opens (glasses / coloured lenses change the ruler)
  's2.q.title': ['قبل ما نبدأ', null, 'Before we start'],
  's2.q.glasses': ['شايل نظارتك؟', 'شايلة نظارتك؟', 'Glasses off?'],
  's2.q.glasses.off': ['إيه، شلتها', null, 'Yes, they’re off'],
  's2.q.glasses.on': ['لا، لابسها', 'لا، لابستها', 'No, still on'],
  's2.q.glasses.ask': ['شيلها لحظة القياس بس — العدسات تغيّر المقاسات، وترجعها بعده على طول.', 'شيليها لحظة القياس بس — العدسات تغيّر المقاسات، وترجعينها بعده على طول.', 'Take them off just for the scan: lenses change the measurements. Put them back right after.'],
  's2.q.lenses': ['لابس عدسات ملونة؟', 'لابسة عدسات ملونة؟', 'Coloured contact lenses?'],
  's2.q.lenses.no': ['لا', null, 'No'],
  's2.q.lenses.yes': ['إيه', null, 'Yes'],
  's2.q.lenses.unsure': ['مو متأكد', 'مو متأكدة', 'Not sure'],
  's2.q.lenses.note': ['تمام — العدسات الملوّنة تغيّر حجم القزحية، فبنقرأ شكل وجهك ونطلب أرقام نظارتك للمقاس.', null, 'Got it. Coloured lenses change the iris size, so we read your shape and ask your glasses’ numbers for the size.'],

  // ── S3 · Guide & live quality (03 + 03a §9) ──────────────────────────────────────────────────
  's3.tip.glasses': ['لو لابس نظارة، شيلها لحظة عشان نقيس صح', 'لو لابسة نظارة، شيليها لحظة عشان نقيس صح', 'Wearing glasses? Take them off for a moment so we measure right.'],
  's3.noface': ['وين رحت؟ رجّع عيونك داخل الـO', 'وين رحتي؟ رجّعي عيونك داخل الـO', "Lost you. Eyes back in the O's."],
  's3.multi': ['البروفة شخصية — وجه واحد بس داخل الـO', null, 'The Fitting is personal. One face in the O.'],
  's3.align': ['حط عيونك داخل الـO', 'حطّي عيونك داخل الـO', "Put your eyes in the O's"],
  's3.far': ['قرّب شوي', 'قرّبي شوي', 'Come a little closer'],
  's3.close': ['بعّد شوي', 'بعّدي شوي', 'Back up a little'],
  's3.dark': ['المكان معتم شوي — قابل النور', 'المكان معتم شوي — قابلي النور', 'A bit dark. Face the light.'],
  's3.backlit': ['النور وراك — لف وخلّه قدّامك', 'النور وراك — لفّي وخلّيه قدّامك', "The light's behind you. Turn to face it."],
  's3.bright': ['النور قوي على وجهك — ابعد عنه شوي', 'النور قوي على وجهك — ابعدي عنه شوي', 'Too much light on your face. Step out of it a little.'],   // NEW (engine hint too-bright)
  's3.height': ['ارفع الجوال لمستوى عيونك', 'ارفعي الجوال لمستوى عيونك', 'Raise the phone to eye level'],
  's3.yaw': ['طالع قدّام، في الكاميرا', 'طالعي قدّام، في الكاميرا', 'Look straight at the camera'],
  's3.roll': ['راسك مايل شوي — عدّله', 'راسك مايل شوي — عدّليه', "Your head's tilted. Level it."],
  's3.pitchUp': ['نزّل ذقنك شوي', 'نزّلي ذقنك شوي', 'Chin down a little'],
  's3.pitchDown': ['ارفع ذقنك شوي', 'ارفعي ذقنك شوي', 'Chin up a little'],
  's3.occluded': ['الشماغ والطرحة عادي، بس خلّ الحواجب وأطراف الخدود باينة', 'الشماغ والطرحة عادي، بس خلّي الحواجب وأطراف الخدود باينة', 'Shemagh or hijab is fine. Just keep your brows and cheek edges visible.'],
  's3.expression': ['وجه طبيعي — الابتسامة خلّها للنتيجة', 'وجه طبيعي — الابتسامة خلّيها للنتيجة', 'Neutral face. Save the smile for the result.'],
  's3.eyes': ['خلّ عيونك مفتوحة طبيعي', 'خلّي عيونك مفتوحة طبيعي', 'Keep your eyes naturally open'],   // NEW (engine hint open-eyes)
  's3.hold': ['ضبطت! خلّك ثابت', 'ضبطتي! خلّيك ثابتة', 'Locked in. Hold still.'],
  's3.manual': ['ابدأ القياس', 'ابدئي القياس', 'Start measuring'],
  's3.lookScreen': ['طالع في الشاشة وافتح عيونك', 'طالعي في الشاشة وافتحي عيونك', 'Look at the screen, eyes open'],   // NEW (X-05: silent iris rejects)
  's3.check.light': ['إضاءة', null, 'Light'],
  's3.check.distance': ['مسافة', null, 'Distance'],
  's3.check.level': ['استقامة', null, 'Level'],
  's3.cm': ['{n} سم', null, '{n} cm'],

  // ── S4 · Scan ────────────────────────────────────────────────────────────────────────────────
  's4.act1': ['نشوفك', null, 'Seeing you'],
  's4.act1.sub': ['نلقط ملامحك، على جوالك', null, 'Reading your features, on your phone'],
  's4.act2': ['نقيسك', null, 'Measuring you'],
  's4.act2.sub': ['مسطرتنا: قزحية عينك ⌀{iris} مم', null, 'Our ruler: your iris, ⌀{iris} mm'],   // {iris} = engine K (01b D2)
  's4.act3': ['نختار لك', null, 'Choosing for you'],
  's4.act3.sub': ['{n, plural, few {من بين # نظارات} other {من بين # نظارة}}', null, '{n, plural, one {Across # frame} other {Across # frames}}'],
  's4.hold': ['خلّك ثابت… نقيس', 'خلّيك ثابتة… نقيس', 'Hold still… measuring'],
  's4.paused': ['وقفنا لين ترجع — نكمّل من نفس المكان', 'وقفنا لين ترجعين — نكمّل من نفس المكان', "Paused until you're back. We'll pick up where we left off."],
  's4.moving': ['اثبت شوي', 'اثبتي شوي', 'Hold a little stiller'],
  's4.cancel': ['إلغاء', null, 'Cancel'],
  's4.ref': ['المرجع: القزحية ⌀{iris} مم · {k}/{n} لقطة · ±{t} مم', null, 'REF IRIS ⌀{iris} MM · {k}/{n} FRAMES · ±{t} MM'],   // NBSP: a unit never wraps alone (T-26)

  // ── S5 · Analysis reveal (03 + 03a §10) ──────────────────────────────────────────────────────
  's5.label': ['وجهك', null, 'Your face'],
  's5.persona': ['{persona}', null, '{persona}'],
  's5.blend.mix': ['أقرب لـ{p1}، وفيك شي من {p2}', null, 'Mostly {p1}, with a touch of {p2}'],
  's5.blend.clear': ['{p1} بوضوح', null, 'Clearly {p1}'],
  's5.yourO': ['هذي الـO حقتك — مرسومة من ملامحك', null, 'This is your O, traced from your features'],
  's5.size': ['مقاسك', null, 'Your size'],
  's5.size.value': ['{min}–{max} مم', null, '{min}–{max} mm'],
  's5.size.explain': ['عرض الإطار اللي يناسب وجهك', null, 'The frame width that suits your face'],
  's5.conf.high': ['دقة عالية', null, 'High accuracy'],
  's5.conf.med': ['دقة جيدة', null, 'Good accuracy'],
  's5.conf.low': ['دقة تقريبية', null, 'Approximate'],
  's5.lowConf': ['لدقة أعلى، أعد القياس بإضاءة أقوى', 'لدقة أعلى، أعيدي القياس بإضاءة أقوى', 'For a sharper read, rescan in brighter light.'],
  's5.lowConf.none': ['لدقة أعلى، أعد القياس', 'لدقة أعلى، أعيدي القياس', 'For a sharper read, rescan.'],
  's5.refOffer': ['عندك نظارة؟ اقرأ أرقامها من الذراع ونضبط المقاس أدق', 'عندك نظارة؟ اقرئي أرقامها من الذراع ونضبط المقاس أدق', 'Have glasses? Read the numbers on the arm for a sharper size'],
  // NEW (docs/05 X-02): size honesty — the reference frame is the primary action when the camera size is approximate
  's5.ref.cta': ['عندك نظارة؟ اقرأ الأرقام من الذراع', 'عندك نظارة؟ اقرئي الأرقام من الذراع', 'Glasses? Read the numbers on the arm'],
  's5.ref.title': ['الأرقام داخل ذراع نظارتك', null, 'The numbers inside your glasses’ arm'],
  's5.ref.sub': ['ثلاثة أرقام، مثل 52 □ 18 140 — نضبط منها مقاسك بالملّي.', null, 'Three numbers, like 52 □ 18 140. They set your size to the millimetre.'],
  's5.ref.go': ['اضبط مقاسي', 'اضبطي مقاسي', 'Sharpen my size'],
  's5.ref.done': ['ضبطنا مقاسك على أرقام نظارتك', null, 'Your size now uses your glasses’ numbers'],
  's5.class.likely': ['غالبًا {c}', null, 'most likely {c}'],
  's5.size.approx': ['تقريبي ±{t} مم', null, 'approx. ±{t} mm'],
  's5.size.within': ['±{t} مم', null, '±{t} mm'],
  's5.pd.approx': ['≈ {v} مم (±{t})', null, '≈ {v} mm (±{t})'],
  's5.m.frameW': ['عرض الإطار المناسب · FRAME W', null, 'Frame width for you · FRAME W'],
  's5.noRuler.child': ['مقاساتك أصغر من أغلب مقاسات الكبار — القياس عند المحل أدق لك', null, 'Your measurements are smaller than most adult sizes: an in-store fitting will be more precise'],
  's5.noRuler.photo': ['ما نعرف أي عدسة صوّرت هالصورة، فما نقدر نحوّلها لملّي', null, 'We can’t tell which lens took this photo, so we can’t turn it into millimetres'],
  's5.noRuler.iris-ruler-unreliable': ['قزحيتك تبان أكبر من المعتاد — ممكن عدسات ملوّنة، فما نعتمدها كمسطرة', null, 'Your iris reads larger than usual (possibly tinted lenses), so we don’t use it as a ruler'],
  's5.confirmRef.q': ['أرقام نظارتك ما تطابق القياس — تتأكد منها؟', 'أرقام نظارتك ما تطابق القياس — تتأكدين منها؟', 'Your glasses’ numbers disagree with the scan. Check them?'],
  's5.confirmRef.edit': ['أعدّل الأرقام', null, 'Edit the numbers'],
  's5.confirmRef.keep': ['الأرقام صحيحة', null, 'They’re right'],
  's5.lenses.yes': ['إيه، لابس', 'إيه، لابسة', 'Yes, I am'],
  's5.lenses.no': ['لا', null, 'No'],
  's5.fabric.q': ['الحجاب لاصق على خدودك؟', null, 'Is your hijab snug against your cheeks?'],   // NEW (X-01: fabric-bounded contour)
  's5.fabric.yes': ['إيه', null, 'Yes'],
  's5.fabric.no': ['لا', null, 'No'],
  's5.why': ['ليش اخترنا لك', null, 'Why we chose these'],
  // NEW (docs/05 X-09): the promise line follows the Match's mechanism when the persona copy would contradict it
  's5.promise.angular': ['اخترنا لك خطوط مستقيمة وزوايا تعطي نعومة ملامحك تحديد.', null, 'We chose straight lines and corners that give your soft contours definition.'],
  's5.promise.upswept': ['اخترنا لك أطراف مرفوعة تشدّ النظر لفوق وللخارج.', null, 'We chose lifted outer corners that draw the eye up and out.'],
  's5.promise.curved': ['اخترنا لك انحناءات تلطّف زوايا ملامحك القوية.', null, 'We chose curves that soften your strong angles.'],
  's5.promise.topWeighted': ['اخترنا لك حضور أقوى في الأعلى يوازن الجزء السفلي من وجهك.', null, 'We chose a stronger top line that balances the lower half of your face.'],
  's5.promise.deep': ['اخترنا لك عدسات أعمق توزّع طول وجهك بأناقة.', null, 'We chose deeper lenses that carry the length of your face gracefully.'],
  's5.promise.horizontal': ['اخترنا لك خط عرضي واضح يكسر طول الوجه.', null, 'We chose a strong horizontal line that breaks up the length of your face.'],
  's5.promise.bottomLight': ['اخترنا لك إطار خفيف من فوق وأعرض شوي من تحت، يوازن جبهتك مع ذقنك.', null, 'We chose light on top and fuller below, to balance your brow and chin.'],
  's5.promise.browLift': ['اخترنا لك حافة علوية واضحة توسّع خط الحواجب وتبرز وجناتك.', null, 'We chose a defined top rim that widens the brow line and frames your cheekbones.'],
  's5.promise.softContrast': ['اخترنا لك انحناءات ناعمة توازن بروز وجناتك.', null, 'We chose soft curves that balance your high cheekbones.'],
  's5.promise.balanced': ['ملامحك متوازنة، فاخترنا عرض على قدّ وجهك وخلّينا الشكل يلعب.', null, 'Your proportions are balanced, so we matched your width and let the shape play.'],
  's5.promise.generic': ['اخترنا الأنسب لمقاسك وملامحك من المجموعة الحالية.', null, 'We chose what suits your size and features best in the current collection.'],
  's5.noRuler': ['هالمرة ما نقدر نعطيك مقاس بالملّي', null, "We can't give you a size in millimetres this time"],
  's5.noRuler.glasses': ['النظارة تغطي القزحية', null, 'Your glasses cover the iris'],
  's5.noRuler.lenses': ['العدسات الملوّنة تغيّر مقاس القزحية', null, 'Coloured lenses change the iris size'],
  // 01b D1 one-tap question: a "yes" disables the iris ruler (the engine then offers the glasses-arm marking)
  's5.lensesQ': ['لابس عدسات لاصقة ملوّنة؟', 'لابسة عدسات لاصقة ملوّنة؟', 'Wearing coloured contact lenses?'],
  's5.lensesUndo': ['ما ألبس عدسات ملوّنة', null, "I'm not wearing coloured lenses"],
  // 01b C27 / D7 f_ab: asked only when a covering hides the temples (engine prompt 'temple-placement')
  's5.temples.q': ['أذرع نظارتك تكون…', 'أذرع نظارتك تكون…', 'Your glasses’ arms go…'],
  's5.temples.over': ['فوق الطرحة أو الشماغ', null, 'Over the fabric'],
  's5.temples.under': ['تحت الطرحة أو الشماغ', null, 'Under the fabric'],
  's5.noShape': ['شكل وجهك ما بان كفاية، فركّزنا على المقاس', null, "Your face shape wasn't clear enough, so we focused on size"],
  's5.cta': ['وريني ثلاثيّتي', null, 'Show me my Triple O'],
  's5.override': ['مو مقتنع؟ اختر شكل وجهك بنفسك', 'مو مقتنعة؟ اختاري شكل وجهك بنفسك', 'Not convinced? Pick your face shape yourself'],
  's5.override.title': ['أي شكل أقرب لوجهك؟', null, 'Which shape is closest to your face?'],
  's5.override.tag': ['اختيارك', null, 'Your choice'],
  's5.override.conf': ['المقاسات من القياس، والشكل من اختيارك', null, 'Sizes from the scan, shape from your choice'],
  's5.rescan': ['أعد القياس', 'أعيدي القياس', 'Rescan'],
  's5.all': ['كل المقاسات', null, 'All measurements'],
  's5.m.faceW': ['عرض الوجه · FACE W', null, 'Face width · FACE W'],
  's5.m.faceL': ['طول الوجه · FACE L', null, 'Face length · FACE L'],
  's5.m.pd': ['المسافة بين البؤبؤين · PD', null, 'Pupillary distance · PD'],
  's5.m.bridge': ['عرض الجسر · BRIDGE', null, 'Bridge width · BRIDGE'],
  's5.m.forehead': ['عرض الجبهة · BROW', null, 'Forehead width · BROW'],
  's5.m.cheek': ['عظام الخد · CHEEK', null, 'Cheekbone width · CHEEK'],
  's5.m.jaw': ['عرض الفك · JAW', null, 'Jaw width · JAW'],
  's5.m.ratio': ['الطول ÷ العرض · L/W', null, 'Length ÷ width · L/W'],
  's5.save': ['احفظ مقاسي على هذا الجهاز', 'احفظي مقاسي على هذا الجهاز', 'Save my size on this device'],
  's5.foot': ['المقاسات تقديرية تساعدك تختار الإطار، وما تغني عن قياس طبي.', null, 'Estimates to help you choose a frame. Not a substitute for a medical measurement.'],
  's5.ref.photo': ['المرجع: القزحية ⌀{iris} مم · صورة وحدة · ±{t} مم', null, 'REF IRIS ⌀{iris} MM · 1 PHOTO · ±{t} MM'],

  // ── S6 · Your Triple O ───────────────────────────────────────────────────────────────────────
  's6.title': ['ثلاثيّتك', null, 'Your Triple O'],
  's6.o1': ['الأنسب لك', null, 'The Match'],
  's6.o2': ['الجريئة', null, 'The Statement'],
  's6.o3': ['المفاجأة', null, 'The Wildcard'],
  's6.yourPick': ['من اختيارك', null, 'Your pick'],
  's6.fit': ['على مقاسك', null, 'Fits you'],
  's6.fitLikely': ['غالبًا على مقاسك', null, 'Likely fits'],
  's6.why': ['ليش تناسبني؟', null, 'Why it suits me'],
  's6.add': ['أضفها للسلة', 'أضيفيها للسلة', 'Add to bag'],
  's6.size.confirm': ['المقاس للتأكيد: {a} أو {b}', null, 'Size to confirm: {a} or {b}'],   // NEW (X-02: rec.size.confirmSize)
  's6.size.one': ['المقاس: {a}', null, 'Size: {a}'],
  's6.sun': ['شمسية', null, 'Sun'],
  's6.optical': ['طبية', null, 'Optical'],
  's6.hint.swipe': ['اسحب على الشاشة وتتغيّر النظارة', 'اسحبي على الشاشة وتتغيّر النظارة', 'Swipe to switch frames'],
  's6.hint.hold': ['اضغط مطوّل وشوف وجهك بدونها', 'اضغطي مطوّل وشوفي وجهك بدونها', 'Press and hold to see yourself without'],
  's6.without': ['بدون', null, 'Without'],
  's6.more': ['{n, plural, zero {ما فيه نظارات زيادة على مقاسك حاليًا} one {نظارة وحدة زيادة على مقاسك} two {نظارتين زيادة على مقاسك} few {# نظارات زيادة على مقاسك} other {# نظارة زيادة على مقاسك}}', null,
    '{n, plural, =0 {No more frames in your size yet} one {1 more in your size} other {# more in your size}}'],
  's6.showAll': ['وريني كل النظارات', null, 'Show all frames'],
  's6.lost': ['رجّع وجهك', 'رجّعي وجهك', 'Bring your face back'],
  's6.came': ['اللي جيت عشانها: {name}', 'اللي جيتي عشانها: {name}', 'The one you came for: {name}'],
  's6.came.fits': ['على مقاسك', null, 'fits you'],
  's6.came.likely': ['غالبًا على مقاسك', null, 'likely fits you'],                // NEW (03a §10.1: same D14 rule)
  's6.came.near': ['قريبة من مقاسك', null, 'close to your size'],                  // NEW (X-12: engine verdict 'near')
  's6.came.wider0': ['أعرض من مقاسك', null, 'wider than your size'],
  's6.came.narrower0': ['أضيق من مقاسك', null, 'narrower than your size'],
  's7.out.wider0': ['أعرض من مقاسك', null, 'wider than your range'],
  's7.out.narrower0': ['أضيق من مقاسك', null, 'narrower than your range'],
  's6.came.wider': ['أعرض من مقاسك بـ{d} مم', null, '{d} mm wider than your size'],
  's6.came.narrower': ['أضيق من مقاسك بـ{d} مم', null, '{d} mm narrower than your size'],
  's6.soldout.tag': ['نفدت', null, 'Sold out'],
  's6.soldout.cta': ['نفدت — شوف توأمها على مقاسك', 'نفدت — شوفي توأمها على مقاسك', 'Sold out. See its twin in your size.'],
  's6.soldout.colour': ['هاللون نفد — شوف {colour}', 'هاللون نفد — شوفي {colour}', 'Sold out in this colour. See {colour}.'],   // NEW (X-13)
  's6.nofit': ['ما عندنا حاليًا إطار داخل مقاسك بالضبط — هذي أقرب الخيارات', null, 'Nothing in stock sits exactly in your range yet. These are the closest.'],
  's6.colour.kohl': ['كُحلي', null, 'Kohl'],
  's6.colour.tortoise': ['صدفي', null, 'Tortoise'],
  's6.colour.crystal': ['كريستال', null, 'Crystal'],
  's6.colour.brass': ['نحاسي', null, 'Brass'],
  's6.colour.ember': ['جمري', null, 'Ember'],
  's6.tint.smoke': ['دخاني', null, 'Smoke'],
  's6.tint.amber': ['عنبري', null, 'Amber'],
  's6.tint.olive': ['زيتوني', null, 'Olive'],
  's6.tint.rose': ['وردي', null, 'Rose'],
  's6.tint.clear': ['شفاف', null, 'Clear'],

  // ── S7 · Frame detail (03 + 03a §10.4) ───────────────────────────────────────────────────────
  's7.why': ['ليش تناسبك؟', null, 'Why it suits you'],
  's7.r.sizeExact': ['عرضها {fw} مم — في قلب مقاسك ({min}–{max} مم).', null, '{fw} mm wide: right in the middle of your {min}–{max} mm range.'],
  's7.r.sizeIn': ['عرضها {fw} مم، داخل مقاسك ({min}–{max} مم).', null, '{fw} mm, inside your {min}–{max} mm range.'],
  's7.r.bridge': ['جسرها {b} مم يناسب عرض أنفك — ما بتنزل على خشمك.', null, "Its {b} mm bridge fits your nose. It won't slide down."],
  's7.r.pd': ['مراكز العدسات {pdf} مم وعيونك {pd} مم — عيونك بالنص.', null, 'Lens centres at {pdf} mm, your PD {pd} mm. Your eyes sit right in the middle.'],
  's7.r.brow': ['حافتها العلوية تمشي مع خط حواجبك.', null, 'The top rim follows your brow line.'],
  's7.r.shape': ['{reason}', null, '{reason}'],
  's7.r.tint': ['عدسة {tint} تمشي مع الدرجة {undertone} لبشرتك.', null, 'The {tint} lens suits your {undertone} undertone.'],
  's7.undertone.warm': ['الدافية', null, 'warm'],
  's7.undertone.cool': ['الباردة', null, 'cool'],
  's7.undertone.neutral': ['المحايدة', null, 'neutral'],
  's7.size.lens': ['العدسة', null, 'Lens'],
  's7.size.bridge': ['الجسر', null, 'Bridge'],
  's7.size.temple': ['الذراع', null, 'Temple'],
  's7.size.unit': ['بالملّي', null, 'in mm'],
  's7.size.pick': ['المقاس', null, 'Size'],                                          // NEW (X-02: size toggle when the size is to confirm)
  's7.nr.size': ['مقاس {s}', null, 'size {s}'],                                        // NEW (X-12)
  's7.cal.range': ['مقاسك', null, 'Your range'],
  's7.cal.this': ['هذي {fw}', null, 'This one {fw}'],
  's7.cal.s': ['صغير', null, 'S'],
  's7.cal.m': ['وسط', null, 'M'],
  's7.cal.l': ['كبير', null, 'L'],
  's7.out.wider': ['أعرض من مقاسك بـ{d} مم', null, '{d} mm wider than your range'],
  's7.out.narrower': ['أضيق من مقاسك بـ{d} مم', null, '{d} mm narrower than your range'],
  's7.nr.title': ['ما ننصحك فيها', null, 'Not for you, and why'],
  's7.nr.wide': ['أعرض من مقاسك بـ{d} مم', null, '{d} mm wider than your range'],
  's7.nr.narrow': ['أضيق من مقاسك بـ{d} مم', null, '{d} mm narrower than your range'],
  's7.nr.echo': ['شكلها يشبه ملامحك بدل ما يوازنها', null, 'Mirrors your features instead of balancing them'],
  's7.nr.bridge': ['جسرها ما يناسب عرض أنفك', null, "Its bridge doesn't suit your nose width"],
  's7.optical': ['تحتاج عدسات طبية؟', 'تحتاجين عدسات طبية؟', 'Need prescription lenses?'],
  's7.live': ['مباشر', null, 'Live'],
  's7.still': ['صورة ثابتة', null, 'Still'],
  's7.add': ['أضفها للسلة · {price}', 'أضيفيها للسلة · {price}', 'Add to bag · {price}'],
  's7.collapse': ['رجوع للتجربة', null, 'Back to the try-on'],

  // ── S8 · Added to bag ────────────────────────────────────────────────────────────────────────
  's8.inBag': ['في السلة', null, 'In your bag'],
  's8.cart': ['روح للسلة', 'روحي للسلة', 'Go to bag'],
  's8.continue': ['كمّل التسوّق', 'كمّلي التسوّق', 'Keep shopping'],
  's8.share': ['شارك بروفتك', 'شاركي بروفتك', 'Share your fitting'],
  's8.pd.q': ['نرفق مسافة عيونك ({pd} مم) مع طلب العدسات؟', null, 'Attach your PD ({pd} mm) to your lens order?'],
  's8.pd.yes': ['إيه، أرفقها', null, 'Yes, attach it'],
  's8.pd.no': ['لا، شكرًا', null, 'No, thanks'],
  's8.pd.note': ['رقم تقديري — الأدق هو اللي في وصفتك الطبية.', null, 'An estimate. The PD on your prescription is more precise.'],
  's8.triple': ['كمّل التجربة', 'كمّلي التجربة', 'Back to the try-on'],
  's8.triple.sub': ['الثلاث على مقاسك، مع بعض.', null, 'All three in your size, together.'],

  // ── S9 · Share composer ──────────────────────────────────────────────────────────────────────
  's9.title': ['شارك بروفتك', 'شاركي بروفتك', 'Share your fitting'],
  's9.noface': ['بدون وجه', null, 'Without my face'],
  's9.face': ['بوجهي', null, 'With my face'],
  's9.size': ['أبيّن مقاسي؟', null, 'Show my size?'],
  's9.snap': ['التقط', 'التقطي', 'Snap'],
  's9.smile': ['أو ابتسم وتنلقط لحالها', 'أو ابتسمي وتنلقط لحالها', '…or just smile'],
  's9.retake': ['إعادة', null, 'Retake'],
  's9.share': ['شارك', 'شاركي', 'Share'],
  's9.download': ['حمّل الصورة', 'حمّلي الصورة', 'Download image'],
  's9.save': ['اضغط مطوّل على الصورة واحفظها', 'اضغطي مطوّل على الصورة واحفظيها', 'Press and hold the image to save it'],
  's9.tip': ['في الستوري، حط ملصق الرابط عشان ربعك يجرّبون', 'في الستوري، حطّي ملصق الرابط عشان ربعك يجرّبون', 'In your story, add a link sticker so friends can try'],
  's9.shareText': ["طلعت «{persona}» في بروفة Triple O's — وأنت أي O؟ {url} #أي_O_أنت", null, "I'm {persona} on the Triple O's Fitting. Which O are you? {url} #WhichOAreYou"],

  // ── F1 · In-app browser ──────────────────────────────────────────────────────────────────────
  'f1.title': ['التطبيق يقفل الكاميرا', null, 'This app blocks the camera'],
  'f1.body': ['افتح الرابط في {browser} وتشتغل البروفة على طول.', 'افتحي الرابط في {browser} وتشتغل البروفة على طول.', 'Open this link in {browser} and the Fitting works right away.'],
  'f1.steps': ['اضغط ⋯ (تشبه شعارنا، صح؟) ← «فتح في المتصفح»', 'اضغطي ⋯ (تشبه شعارنا، صح؟) ← «فتح في المتصفح»', 'Tap ⋯ (looks like our logo, right?) → “Open in browser”'],
  'f1.copy': ['انسخ الرابط', 'انسخي الرابط', 'Copy link'],
  'f1.chrome': ['افتح في كروم', 'افتحي في كروم', 'Open in Chrome'],
  'f1.anyway': ['جرّب هنا على كل حال', 'جرّبي هنا على كل حال', 'Try here anyway'],
  'f1.nocam': ['كمّل بدون كاميرا', 'كمّلي بدون كاميرا', 'Continue without camera'],
  'f1.browser.ios': ['سفاري', null, 'Safari'],
  'f1.browser.android': ['كروم', null, 'Chrome'],
  't.copied': ['انتسخ الرابط', null, 'Link copied'],

  // ── F2 · Camera denied / missing / busy ──────────────────────────────────────────────────────
  'f2.title': ['الكاميرا مقفلة', null, 'The camera is off'],
  'f2.body': ['التحليل يحتاج الكاميرا — افتح لها الإذن من الإعدادات وجرّب مرة ثانية. وصورتك ما تطلع من جوالك.', 'التحليل يحتاج الكاميرا — افتحي لها الإذن من الإعدادات وجرّبي مرة ثانية. وصورتك ما تطلع من جوالك.', 'The analysis needs the camera. Allow it in Settings and try again. Your picture never leaves your phone.'],
  'f2.ios': ['في سفاري: اضغط «ᴀA» في شريط العنوان ← إعدادات موقع الويب ← الكاميرا ← السماح', 'في سفاري: اضغطي «ᴀA» في شريط العنوان ← إعدادات موقع الويب ← الكاميرا ← السماح', 'In Safari: tap “ᴀA” in the address bar → Website Settings → Camera → Allow'],
  'f2.android': ['في كروم: اضغط رمز الإعدادات جنب الرابط ← الأذونات ← الكاميرا ← السماح', 'في كروم: اضغطي رمز الإعدادات جنب الرابط ← الأذونات ← الكاميرا ← السماح', 'In Chrome: tap the settings icon by the URL → Permissions → Camera → Allow'],
  'f2.retry': ['حاول مرة ثانية', 'حاولي مرة ثانية', 'Try again'],
  'f2.selfie': ['ارفع سيلفي', 'ارفعي سيلفي', 'Upload a selfie'],
  'f2.selfie.note': ['الصورة تنحلّل على جوالك وما تنرفع', null, 'The photo is analysed on your phone and never uploaded'],
  'f2.nocam': ['البروفة بدون كاميرا', null, 'Fitting without camera'],
  'f2.missing': ['ما لقينا كاميرا في جهازك', null, 'No camera found on this device'],
  'f2.busy': ['الكاميرا مشغولة بتطبيق ثاني — اقفله وجرّب', 'الكاميرا مشغولة بتطبيق ثاني — اقفليه وجرّبي', 'The camera is busy in another app. Close it and try again.'],
  'f2.selfie.bad': ['ما قدرنا نقرأ الوجه في الصورة — جرّب صورة من قدّام وبإضاءة حلوة', 'ما قدرنا نقرأ الوجه في الصورة — جرّبي صورة من قدّام وبإضاءة حلوة', "We couldn't read a face in that photo. Try a front-facing, well-lit one."],

  // ── F3 · No face / several faces ─────────────────────────────────────────────────────────────
  'f3.wink': ['ما لقينا وجه… متأكد إنك مو قطوة؟', 'ما لقينا وجه… متأكدة إنك مو قطوة؟', "No face found… sure you're not a cat?"],
  'f3.tip1': ['خلّ الجوال بمستوى عيونك', 'خلّي الجوال بمستوى عيونك', 'Phone at eye level'],
  'f3.tip2': ['قابل النور', 'قابلي النور', 'Face the light'],
  'f3.tip3': ['عيونك في الـO، ووجهك كامل داخل الدائرة', null, "Eyes in the O's, your whole face in the circle"],

  // ── F4 · Ring-Light ──────────────────────────────────────────────────────────────────────────
  'f4.on': ['المكان معتم — حوّلنا الـO لإضاءة', null, "It's dim, so we turned the O into a ring light"],
  'f4.bright': ['علّ سطوع الشاشة للآخر', 'علّي سطوع الشاشة للآخر', 'Turn your screen brightness all the way up'],
  'f4.still': ['لسا معتم — روح لمكان أنور', 'لسا معتم — روحي لمكان أنور', 'Still dim. Move somewhere brighter.'],
  'f4.off': ['طفّ الإضاءة', 'طفّي الإضاءة', 'Ring light off'],
  'f4.onBtn': ['شغّل ضوء الحلقة', 'شغّلي ضوء الحلقة', 'Ring light on'],

  // ── F5 · Loading / slow / unsupported ────────────────────────────────────────────────────────
  'f5.load': ['نجهّز الصالون…', null, 'Preparing the salon…'],
  'f5.slow': ['النت بطيء شوي… تقريبًا خلصنا', null, 'Slow connection… almost there'],
  'f5.once': ['نحمّل أداة القياس مرة وحدة، والمرات الجاية أسرع', null, 'The measuring tool loads once. Next time is faster.'],
  'f5.fail': ['ما قدرنا نحمّل أداة القياس', null, "We couldn't load the measuring tool"],
  'f5.unsupported': ['جهازك ما يدعم التحليل بالكاميرا — جرّب من جوال ثاني أو متصفح أحدث', 'جهازك ما يدعم التحليل بالكاميرا — جرّبي من جوال ثاني أو متصفح أحدث', "This device can't run the camera analysis. Try another phone or a newer browser."],
  'f5.lite': ['خففنا المؤثرات عشان تمشي أسرع', null, 'We lightened the effects so it runs smoother'],

  // ── F6 · Fitting without camera ──────────────────────────────────────────────────────────────
  'f6.title': ['بروفة بدون كاميرا', null, 'Fitting without camera'],
  'f6.intro': ['بدون كاميرا؟ عادي — ثلاث خطوات ونطلع لك اختيار قريب.', null, 'No camera? No problem. Three steps to a close pick.'],
  'f6.q1': ['أي شكل أقرب لوجهك؟', null, 'Which shape is closest to your face?'],
  'f6.q2': ['اقرأ الأرقام داخل ذراع نظارتك', 'اقرئي الأرقام داخل ذراع نظارتك', 'Read the numbers inside the arm of your current glasses'],
  'f6.q2.eg': ['مثل: 52 □ 18 140', null, 'e.g. 52 □ 18 140'],
  'f6.noGlasses': ['ما عندي نظارة', null, "I don't have glasses"],
  'f6.notSure': ['مو متأكد', 'مو متأكدة', 'Not sure'],
  'f6.bad': ['الرقم غريب شوي — تأكد منه', 'الرقم غريب شوي — تأكدي منه', 'That number looks off. Double-check it.'],
  'f6.q3': ['وش ذوقك؟', null, "What's your style?"],
  'f6.s1': ['هادي وكلاسيكي', null, 'Quiet classic'],
  'f6.s2': ['جريء ويلفت', null, 'Bold statement'],
  'f6.s3': ['خفيف وعملي', null, 'Light and practical'],
  'f6.next': ['التالي', null, 'Next'],
  'f6.done': ['وريني ثلاثيّتي', null, 'Show me my Triple O'],
  'f6.tag': ['اختيار تقريبي', null, 'Approximate pick'],
  'f6.upgrade': ['للدقة الكاملة جرّب البروفة بالكاميرا', 'للدقة الكاملة جرّبي البروفة بالكاميرا', 'For full precision, try the camera Fitting'],

  // ── F7 · Offline ─────────────────────────────────────────────────────────────────────────────
  'f7.offline': ['النت فصل — إذا حمّلنا الأداة قبل، نكمّل عادي', null, "You're offline. If the tool already loaded, we'll carry on."],
  'f7.cartOffline': ['نحتاج النت عشان نضيفها للسلة', null, 'We need a connection to add it to your bag'],

  // ── F8 · Interrupted ─────────────────────────────────────────────────────────────────────────
  'f8.away': ['وقّفنا الكاميرا وأنت برّا', 'وقّفنا الكاميرا وأنتِ برّا', 'We paused the camera while you were away'],
  'f8.idle': ['وقّفنا الكاميرا عشان البطارية', null, 'Camera paused to save battery'],
  'f8.resume': ['كمّل', 'كمّلي', 'Resume'],
  'f8.rotate': ['البروفة أحلى والجوال واقف', null, 'The Fitting works best upright'],
  'f8.rotate.sub': ['لف جوالك', 'لفّي جوالك', 'Rotate your phone'],
  't.camStopped': ['وقّفنا الكاميرا', null, 'Camera stopped'],
  't.camOn': ['شغّلها', 'شغّليها', 'Turn it on'],
  't.restart': ['نبدأ من جديد', null, "Let's start over"],

  // ── Engine notice / caveat codes (docs/05 X-12; engine texts are the fallback, these add AR-feminine) ────
  'n.rescan-look-straight': ['طالع في الكاميرا مباشرة وأعد القياس.', 'طالعي في الكاميرا مباشرة وأعيدي القياس.', 'Look straight into the camera and rescan.'],
  'n.rescan-neutral-face': ['خلّ وجهك طبيعي بدون ابتسامة، وأعد القياس.', 'خلّي وجهك طبيعي بدون ابتسامة، وأعيدي القياس.', 'Keep a neutral face, no smile, and rescan.'],
  'n.rescan-open-eyes': ['خلّ عيونك مفتوحة طبيعي، وأعد القياس.', 'خلّي عيونك مفتوحة طبيعي، وأعيدي القياس.', 'Keep your eyes naturally open and rescan.'],
  'n.rescan-hold-still': ['اثبت لحظة أثناء القياس، وأعده.', 'اثبتي لحظة أثناء القياس، وأعيديه.', 'Hold still during the scan and rescan.'],
  'n.rescan-more-light': ['المكان معتم — قابل النور وأعد القياس.', 'المكان معتم — قابلي النور وأعيدي القياس.', 'It’s dim. Face the light and rescan.'],
  'n.rescan-light-behind-you': ['النور وراك — خلّه قدّامك وأعد القياس.', 'النور وراك — خلّيه قدّامك وأعيدي القياس.', 'The light is behind you. Face it and rescan.'],
  'n.rescan-too-bright': ['النور قوي على وجهك — ابعد عنه شوي وأعد القياس.', 'النور قوي على وجهك — ابعدي عنه شوي وأعيدي القياس.', 'Too much light on your face. Step out of it a little and rescan.'],
  'n.rescan-look-at-screen': ['طالع في الشاشة وعيونك مفتوحة، وأعد القياس.', 'طالعي في الشاشة وعيونك مفتوحة، وأعيدي القياس.', 'Look at the screen with your eyes open, then rescan.'],
  'n.no-match-filter': ['ما فيه إطار يطابق اختيارك الحالي — جرّب «الاثنين» أو «للكل».', 'ما فيه إطار يطابق اختيارك الحالي — جرّبي «الاثنين» أو «للكل».', 'Nothing matches your current choice. Try “Both” or “Everyone”.'],
  'n.no-match-filter.type': ['ما عندنا حاليًا نظارات من هالنوع على مقاسك — جرّب «الاثنين».', 'ما عندنا حاليًا نظارات من هالنوع على مقاسك — جرّبي «الاثنين».', 'No frames of this kind in your size yet. Try “Both”.'],
  'n.no-match-filter.audience': ['ما عندنا حاليًا نظارات لهالاختيار على مقاسك — جرّب «للكل».', 'ما عندنا حاليًا نظارات لهالاختيار على مقاسك — جرّبي «للكل».', 'No frames for this choice in your size yet. Try “Everyone”.'],
  'n.no-match-filter.excluded': ['كل الإطارات مستبعدة باختياراتك الحالية.', null, 'Your current choices exclude every frame.'],
  'n.shape-only': ['الإطارات اللي على مقاسك حاليًا ما تناسب ملامحك — هذي أقرب الخيارات.', null, 'The frames in your size don’t suit your features yet. These are the closest.'],
  'n.rx-limits': ['قوة عدساتك الطبية تحتاج مقاسات عدسة معيّنة، وما عندنا حاليًا اللي يناسبها.', null, 'Your prescription needs specific lens sizes, and none in the collection suit it yet.'],
  'n.rx-limits.pd': ['ما عندنا حاليًا إطار يوسّط العدسات على عيونك بالضبط.', null, 'No frame in the collection centres its lenses on your eyes yet.'],
  'n.no-catalogue': ['المجموعة مو متوفرة الحين — جرّب بعد شوي.', 'المجموعة مو متوفرة الحين — جرّبي بعد شوي.', 'The collection isn’t available right now. Try again shortly.'],
  'n.no-stock': ['كل الإطارات اللي على مقاسك نفدت حاليًا.', null, 'Every frame in your size is sold out right now.'],
  'n.sold-out-matches': ['بعض الأنسب لك نفد، فعرضنا اللي بعده.', null, 'Some of your best matches are sold out, so we show the next ones.'],
  'n.limited-pd': ['المسافة بين عيونك تحدّ الإطارات المتوفرة بمقاسك.', null, 'Your eye spacing narrows the frames available in your size.'],
  'n.limited-sizes': ['المقاسات المتوفرة حاليًا في مجموعتنا محدودة لمقاسك.', null, 'Limited sizes in the current collection for your measurements.'],
  'n.limited-bridge': ['جسر أنفك يحتاج وسادات أو جسر منخفض، والمتوفر منها محدود.', null, 'Your nose bridge needs pads or a low-bridge fit, and few are available.'],
  'n.limited-matches': ['لقينا أقل من ثلاث نظارات تستاهل تكون في ثلاثيّتك — وما نكمّلها بأي شي.', null, 'Fewer than three frames are good enough for your Triple O, and we won’t pad it.'],
  'n.size-edge': ['أقرب إطار عندنا يبعد {d} مم عن مقاسك المثالي.', null, 'Our closest frame is {d} mm from your ideal width.'],
  'n.size-edge.wide': ['أقرب إطار عندنا يبعد {d} مم عن مقاسك المثالي — أعرض إطار عندنا {w} مم.', null, 'Our closest frame is {d} mm from your ideal width: our widest is {w} mm.'],
  'n.size-edge.narrow': ['أقرب إطار عندنا يبعد {d} مم عن مقاسك المثالي — أضيق إطار عندنا {w} مم.', null, 'Our closest frame is {d} mm from your ideal width: our narrowest is {w} mm.'],
  'n.reference-conflict': ['أرقام نظارتك ما تطابق القياس، فاعتمدنا القياس — تأكد من الأرقام.', 'أرقام نظارتك ما تطابق القياس، فاعتمدنا القياس — تأكدي من الأرقام.', 'Your glasses’ numbers disagree with the scan, so we kept the scan. Check the numbers.'],
  'n.confirm-lenses': ['قزحيتك تبان أكبر من المعتاد — لو لابس عدسات ملوّنة قول لنا.', 'قزحيتك تبان أكبر من المعتاد — لو لابسة عدسات ملوّنة قولي لنا.', 'Your iris reads larger than usual. Tell us if you wear coloured lenses.'],
  'n.no-fit.none': ['ما عندنا حاليًا إطار داخل مقاسك.', null, 'Nothing in the collection sits in your range yet.'],
  'n.no-fit': ['ما عندنا حاليًا إطار داخل مقاسك بالضبط — هذي أقرب الخيارات.', null, 'Nothing sits exactly in your range yet. These are the closest.'],
  'n.kids-sizing': ['مقاساتك أصغر من أغلب مقاسات الكبار — القياس عند المحل أدق لك.', null, 'Your measurements are smaller than most adult sizes: an in-store fitting will be more precise.'],
  'n.measured-pd-needed': ['لطلب عدسات طبية نحتاج مسافة الحدقتين (PD) من فاحص النظر — قياس الكاميرا تقريبي.', null, 'To order prescription lenses we need your PD from your optometrist: the camera value is an estimate.'],
  'n.rx-invalid': ['بيانات الوصفة ناقصة.', null, 'The prescription details are incomplete.'],
  'n.reference-only': ['مقاسك مبني على الأرقام المكتوبة على ذراع نظارتك.', null, 'Your size is based on the numbers printed on your glasses’ arm.'],
  'n.shape-unknown': ['شكل وجهك ما بان كفاية، فركّزنا على المقاس.', null, 'Your face shape wasn’t clear enough, so we focused on your size.'],
  'n.shape-covered': ['ركّزنا على مقاسك وعيونك وحواجبك.', null, 'We focused on your size, your eyes and your brows.'],
  'n.rescan-center': ['خلّ وجهك في وسط الإطار، وأعد القياس.', 'خلّي وجهك في وسط الإطار، وأعيدي القياس.', 'Centre your face in the frame, then rescan.'],
  'n.rescan-tilt-level': ['عدّل ميلان راسك، وأعد القياس.', 'عدّلي ميلان راسك، وأعيدي القياس.', 'Keep your head level, then rescan.'],
  'n.rescan-chin-up': ['ارفع ذقنك شوي، وأعد القياس.', 'ارفعي ذقنك شوي، وأعيدي القياس.', 'Raise your chin a little, then rescan.'],
  'n.rescan-chin-down': ['نزّل ذقنك شوي، وأعد القياس.', 'نزّلي ذقنك شوي، وأعيدي القياس.', 'Lower your chin a little, then rescan.'],
  'n.rescan-no-face': ['ضاع وجهك من الكاميرا — خلّه داخل الإطار وأعد القياس.', 'ضاع وجهك من الكاميرا — خلّيه داخل الإطار وأعيدي القياس.', 'We lost your face. Keep it inside the frame, then rescan.'],
  'n.remove-glasses': ['شيل نظارتك الحالية وأعد القياس — العدسات تغيّر المقاسات.', 'شيلي نظارتك الحالية وأعيدي القياس — العدسات تغيّر المقاسات.', 'Take off your current glasses and rescan; their lenses change the measurements.'],
  'n.move-back': ['ابعد الجوال شوي وأعد القياس.', 'ابعدي الجوال شوي وأعيدي القياس.', 'Hold the phone a little further away and rescan.'],
  'n.move-closer': ['قرّب الجوال شوي وأعد القياس.', 'قرّبي الجوال شوي وأعيدي القياس.', 'Bring the phone a little closer and rescan.'],
  'n.rescan': ['القراءة غير منطقية — أعد القياس بإضاءة أفضل.', 'القراءة غير منطقية — أعيدي القياس بإضاءة أفضل.', 'That reading looks implausible. Rescan in better light.'],
  'n.no-width': ['ما قدرنا نقيس عرض الوجه — أعد القياس أو اكتب مقاس نظارتك الحالية.', 'ما قدرنا نقيس عرض الوجه — أعيدي القياس أو اكتبي مقاس نظارتك الحالية.', 'We couldn’t measure your width. Rescan, or enter the size printed on your current glasses.'],
  'n.needs-scale': ['العدسات الملوّنة تغيّر حجم القزحية، فما نقدر نقيس المقاس بالمليمتر. اكتب مقاس نظارتك الحالية (المكتوب على ذراعها).', 'العدسات الملوّنة تغيّر حجم القزحية، فما نقدر نقيس المقاس بالمليمتر. اكتبي مقاس نظارتك الحالية (المكتوب على ذراعها).', 'Coloured lenses change how big the iris looks, so we can’t size you in millimetres. Enter the size printed on the arm of your current glasses.'],
  // ── Pick caveats (engine caveat codes → S7; round 2: every code has copy, AR-feminine where the verb needs it) ──────
  'c.cheekMayTouch': ['عدستها عميقة — ممكن تلمس خدودك إذا ابتسمت، جرّبها وأنت تبتسم.', 'عدستها عميقة — ممكن تلمس خدودك إذا ابتسمتِ، جرّبيها وأنتِ تبتسمين.', 'A deep lens: it may touch your cheeks when you smile, so try it on smiling.'],
  'c.sizeNear.wider': ['عرضها {fw} مم — أعرض من نطاقك المثالي ({min}–{max} مم) بـ{d} مم، ولسّا ضمن الحد المقبول.', null, '{fw} mm: {d} mm wider than your ideal {min}–{max} mm, still within tolerance.'],
  'c.sizeNear.narrower': ['عرضها {fw} مم — أضيق من نطاقك المثالي ({min}–{max} مم) بـ{d} مم، ولسّا ضمن الحد المقبول.', null, '{fw} mm: {d} mm narrower than your ideal {min}–{max} mm, still within tolerance.'],
  'c.sizeNear.wider.sun': ['عرضها {fw} مم — أعرض من نطاقك المثالي للشمسية ({min}–{max} مم) بـ{d} مم، ولسّا ضمن الحد المقبول.', null, '{fw} mm: {d} mm wider than your ideal sunglasses {min}–{max} mm, still within tolerance.'],
  'c.sizeNear.narrower.sun': ['عرضها {fw} مم — أضيق من نطاقك المثالي للشمسية ({min}–{max} مم) بـ{d} مم، ولسّا ضمن الحد المقبول.', null, '{fw} mm: {d} mm narrower than your ideal sunglasses {min}–{max} mm, still within tolerance.'],
  'c.sizeUncertain': ['دقة المقاس ±{sd} مم — لدقة أعلى اكتب الأرقام اللي على ذراع نظارتك.', 'دقة المقاس ±{sd} مم — لدقة أعلى اكتبي الأرقام اللي على ذراع نظارتك.', 'Size accuracy is ±{sd} mm. For a sharper fit, enter the numbers printed on your glasses’ arm.'],
  'c.cameraPdNotForOrder': ['للعدسات الطبية نعتمد مسافة الحدقتين (PD) من فاحص النظر — قياس الكاميرا تقديري (±{sd} مم).', null, 'For prescription lenses we use the PD from your optometrist: the camera value is an estimate (±{sd} mm).'],
  'c.adjustAtFitting': ['فيه فرق بسيط في ارتفاع العينين ({dh} مم) — تنضبط النظارة عند التسليم.', null, 'Your pupils differ in height by {dh} mm: the frame is adjusted at fitting.'],
  'c.adjustAtFitting.side': ['فيه فرق بسيط بين الجهتين — تنضبط النظارة عند التسليم.', null, 'There is a small left–right difference: the frame is adjusted at fitting.'],
  'c.lowBridgeFixed': ['جسرها ثابت وجسر أنفك منخفض — ممكن تنزل شوي، والوسادات القابلة للتعديل أثبت.', null, 'A fixed bridge on a lower nose bridge may slip a little: adjustable pads hold better.'],
  'c.rxEdge': ['مع قوة {F} وعدسة {A} مم ممكن تطلع الحواف أسمك.', null, 'With {F} lenses and a {A} mm lens, the edges may be thicker.'],
  'c.templeTight': ['أضيق من عرض رأسك عند الأذن بـ{d} مم — ممكن تضغط شوي.', null, 'It is {d} mm narrower than your head at the hinges, so it may press slightly.'],
  'c.referenceOnly': ['المقاس مبني على الأرقام المكتوبة على ذراع نظارتك.', null, 'The size is based on the numbers printed on your glasses’ arm.'],
  // ── «الاثنين» (prefs.type 'any'): what the triad holds (engine recommendation.typeMix, round 2) ────────────────────
  'tm.mixed': ['طبية وشمسية، مثل ما طلبت', 'طبية وشمسية، مثل ما طلبتِ', 'Optical and sun, as you asked'],
  'tm.noSun': ['ما لقينا شمسية تناسب مقاسك حاليًا — فكلها طبية.', null, 'No sunglasses suit your size yet, so these are all optical.'],
  'tm.noOptical': ['ما لقينا طبية تناسب مقاسك حاليًا — فكلها شمسية.', null, 'No optical frames suit your size yet, so these are all sunglasses.'],

  // ── §10 Personas (names, compliment line, shape reason) ──────────────────────────────────────
  'persona.pearl': ['اللؤلؤة', null, 'The Pearl'],
  'persona.pearl.line': ['التوازن اللي الكل يدوّره — أغلب الإطارات تحبك.', null, "The balance everyone's after. Most frames love you."],
  'persona.pearl.reason': ['ملامحك متوازنة، فاخترنا عرض على قدّ وجهك وخلّينا الشكل يلعب.', null, 'Your proportions are balanced, so we matched your width and let the shape play.'],
  'persona.moon': ['البدر', null, 'The Full Moon'],
  'persona.moon.line': ['ملامح ناعمة ودافية — والزوايا تعطيها حضور.', null, 'Soft, warm features. Angles give them presence.'],
  'persona.moon.lineSoft': ['ملامح ناعمة ودافية، والتحديد يعطيها حضور.', null, 'Soft, warm features. Definition gives them presence.'],
  'persona.moon.reason': ['الخطوط المستقيمة والزوايا تعطي نعومة ملامحك تحديد.', null, 'Straight lines and corners add definition to your soft features.'],
  'persona.tuwaiq': ['طويق', null, 'The Tuwaiq'],
  'persona.tuwaiq.line': ['خطوط واضحة وقوة هادية — والدوائر تكمّلها.', null, 'Clear lines, quiet strength. Curves complete them.'],
  'persona.tuwaiq.lineSoft': ['خطوط واضحة وقوة هادية.', null, 'Clear lines, quiet strength.'],
  'persona.tuwaiq.reason': ['الإطار الدائري والبيضاوي يلطّف زوايا ملامحك القوية.', null, 'Round and oval frames soften your strong angles.'],
  'persona.palm': ['النخلة', null, 'The Palm'],
  'persona.palm.line': ['طول وأناقة — والإطار العريض يوازنك.', null, 'Tall and elegant. A wider frame balances you.'],
  'persona.palm.reason': ['العدسات العميقة والإطار العريض يوزّعون طول ملامحك بأناقة.', null, 'Deeper lenses and a wider frame carry your length gracefully.'],
  'persona.sail': ['الشراع', null, 'The Sail'],
  'persona.sail.line': ['جبهة عريضة وذقن رشيق — ملامح تلفت.', null, 'A wide brow and a graceful chin. Striking.'],
  'persona.sail.reason': ['إطار خفيف من فوق وأعرض شوي من تحت يوازن جبهتك مع ذقنك.', null, 'Light on top and fuller below: it balances brow and chin.'],
  'persona.falcon': ['الصقر', null, 'The Falcon'],
  'persona.falcon.line': ['وجنات بارزة ونظرة حادة — والبيضاوي يبرزها.', null, 'High cheekbones, a sharp gaze. Ovals frame them.'],
  'persona.falcon.lineSoft': ['وجنات بارزة ونظرة حادة.', null, 'High cheekbones, a sharp gaze.'],
  'persona.falcon.reason': ['البيضاوي أو الكات آي بحافة علوية واضحة يبرز وجناتك.', null, 'An oval or cat-eye with a defined top rim spotlights your cheekbones.'],
  'persona.dune': ['الكثيب', null, 'The Dune'],
  'persona.dune.line': ['قاعدة ثابتة وحضور هادي — والحافة العلوية القوية توازنك.', null, 'Grounded and calm. A strong top rim balances you.'],
  'persona.dune.lineSoft': ['قاعدة ثابتة وحضور هادي.', null, 'Grounded and calm.'],
  'persona.dune.reason': ['إطار براو لاين أو كات آي يعطي الجزء العلوي من وجهك حضور.', null, 'Browline or cat-eye frames lift the upper face.'],

  // ── §11 Share card ───────────────────────────────────────────────────────────────────────────
  'card.edition': ['بروفة · Look N°{nnnn}', null, 'The Fitting · Look N°{nnnn}'],
  'card.i': ['أنا', null, "I'm"],
  'card.o1': ['الأنسب', null, 'The Match'],
  'card.o2': ['الجريئة', null, 'The Statement'],
  'card.o3': ['المفاجأة', null, 'The Wildcard'],
  'card.size': ['مقاسي {min}–{max} مم', null, 'My size {min}–{max} mm'],
  'card.sizeClass': ['مقاسي {c}', null, 'My size {c}'],                                 // NEW (X-02: the engine size class)
  'card.hook': ['وأنت… أي O؟', 'وأنتِ… أي O؟', 'And you, which O?'],
  'card.alt': ['بطاقة بروفة: {persona}، وثلاث نظارات', null, 'Fitting card: {persona}, with three frames'],

  // ── §12.3 Privacy UI ─────────────────────────────────────────────────────────────────────────
  'p.erase': ['امسح بياناتي', 'امسحي بياناتي', 'Erase my data'],
  't.saved': ['انحفظ على جهازك', null, 'Saved on this device'],
  't.erased': ['انمسحت', null, 'Erased'],

  // ── §13.1 Dialogs ────────────────────────────────────────────────────────────────────────────
  'dlg.leave.title': ['تطلع من البروفة؟', 'تطلعين من البروفة؟', 'Leave the Fitting?'],
  'dlg.leave.body': ['نتيجتك ما تنحفظ إلا لو حفظتها.', 'نتيجتك ما تنحفظ إلا لو حفظتيها.', "Your result isn't kept unless you saved it."],
  'dlg.leave.yes': ['إيه، اطلع', 'إيه، اطلعي', 'Yes, leave'],
  'dlg.leave.no': ['لا، كمّل', 'لا، كمّلي', 'Stay'],
  'dlg.erase.title': ['أكيد تمسح مقاسك المحفوظ؟', 'أكيد تمسحين مقاسك المحفوظ؟', 'Erase your saved size?'],
  'dlg.erase.yes': ['امسح', 'امسحي', 'Erase'],
  'dlg.erase.no': ['لا', null, 'Cancel'],

  // ── §13.2 Toasts ─────────────────────────────────────────────────────────────────────────────
  't.added': ['انضافت للسلة', null, 'Added to bag'],
  't.addFail': ['ما قدرنا نضيفها للسلة — جرّب مرة ثانية', 'ما قدرنا نضيفها للسلة — جرّبي مرة ثانية', "Couldn't add it to your bag. Try again."],
  't.retry': ['جرّب مرة ثانية', 'جرّبي مرة ثانية', 'Try again'],
  't.error': ['صار شي غلط من عندنا — جرّب مرة ثانية', 'صار شي غلط من عندنا — جرّبي مرة ثانية', 'Something went wrong on our side. Try again.'],

  // ── §13.3 Accessibility labels (+ 03a a11y.reticle) ──────────────────────────────────────────
  'a11y.close': ['اقفل البروفة', null, 'Close the Fitting'],
  'a11y.stop': ['أوقف الكاميرا', null, 'Stop camera'],
  'a11y.tally.on': ['الكاميرا شغّالة — أوقفها', 'الكاميرا شغّالة — أوقفيها', 'Camera on. Stop camera'],
  'a11y.tally.off': ['الكاميرا طافية — شغّلها', 'الكاميرا طافية — شغّليها', 'Camera off. Turn it on'],
  'a11y.sound': ['صوت الصالون', null, 'Salon sound'],
  'a11y.progress': ['الفصل {n} من 3: {name}', null, 'Act {n} of 3: {name}'],
  'a11y.portal': ['الإطار {n} من 3، {label}، {name}', null, 'Frame {n} of 3, {label}, {name}'],
  'a11y.compare': ['قبل وبعد، اضغط مطوّل', 'قبل وبعد، اضغطي مطوّل', 'Before and after, press and hold'],
  'a11y.sunOptical': ['شمسية أو طبية', null, 'Sun or optical'],
  'a11y.snap': ['صوّر لقطتك', 'صوّري لقطتك', 'Snap your look'],
  'a11y.sheetExpand': ['وسّع التفاصيل', 'وسّعي التفاصيل', 'Expand details'],
  'a11y.sheetCollapse': ['صغّر التفاصيل', 'صغّري التفاصيل', 'Collapse details'],
  'a11y.readout': ['{label} {value} ملّي، زائد ناقص {tol}', null, '{label} {value} millimetres, plus or minus {tol}'],
  'a11y.loading': ['جاري التحميل', null, 'Loading'],
  'a11y.swatch': ['اللون: {colour}', null, 'Colour: {colour}'],
  'a11y.frozen': ['ثبّتنا الصورة للتحليل — ما تنحفظ', null, 'Frame frozen for analysis. Not saved.'],
  'a11y.reticle': ['حط عيونك داخل الـO، ولمّا تنضبط تبدأ البروفة', 'حطّي عيونك داخل الـO، ولمّا تنضبط تبدأ البروفة', "Line your eyes up with the O's. The Fitting starts when they lock."],
  'a11y.brand': ["Triple O's · تربل أوز", null, "Triple O's · تربل أوز"],

  // ── the classic room.ooo.sa look (app/ui/classic.js and the screens built on it) ─────────────
  'c.store': ['رجوع للمتجر', null, 'Back to the store'],
  'c.back': ['رجوع', null, 'Back'],
  'c.rights': ['الحقوق محفوظة', null, 'All rights reserved'],
  'c.brand': ['تـربل أوز', null, "Triple O's"],
  'c.w.title': ['اكتشف نظارتك', 'اكتشفي نظارتك', 'Find your glasses'],
  'c.w.sub': ['نحلل ملامح وجهك ونرشّح لك الأنسب من تشكيلتنا', null, 'We read your features and pick the best frames in our collection for you'],
  'c.w.cta': ['ابدأ التحليل', 'ابدئي التحليل', 'Start the analysis'],
  'c.w.saved': ['عندك مقاس محفوظ — شوف نظاراتك', 'عندك مقاس محفوظ — شوفي نظاراتك', 'You have a saved size: see your frames'],
  'c.w.how': ['كيف يشتغل التحليل؟', null, 'How does the analysis work?'],
  'c.w.s1': ['وجّه الكاميرا', 'وجّهي الكاميرا', 'Face the camera'],
  'c.w.s1d': ['على وجهك', null, 'Point it at you'],
  'c.w.s2': ['نحلّل ملامحك', null, 'We read your features'],
  'c.w.s2d': ['بدقة عالية', null, 'Precisely'],
  'c.w.s3': ['نرشّح لك الأنسب', null, 'We pick the best'],
  'c.w.s3d': ['من تشكيلتنا', null, 'From our collection'],
  'c.p.title': ['عشان نعطيك نتيجة دقيقة', null, 'For an accurate result'],
  'c.p.sub': ['سوّ هالأشياء قبل ما نبدأ:', 'سوّي هالأشياء قبل ما نبدأ:', 'Do these before we start:'],
  'c.p.t1': ['ارفع شعرك عن جبهتك', 'ارفعي شعرك عن جبهتك', 'Lift your hair off your forehead'],
  'c.p.t1d': ['عشان نشوف حدود وجهك بوضوح', null, 'So we can see the outline of your face'],
  'c.p.t2': ['واجه الكاميرا مباشرة', 'واجهي الكاميرا مباشرة', 'Face the camera straight on'],
  'c.p.t2d': ['لا تميل راسك يمين أو يسار', 'لا تميلين راسك يمين أو يسار', "Don't tilt your head left or right"],
  'c.p.t3': ['إضاءة جيدة + شيل النظارة', 'إضاءة جيدة + شيلي النظارة', 'Good light + glasses off'],
  'c.p.t3d': ['وجهك واضح بدون ظلال', null, 'Your face clear, no shadows'],
  'c.p.noteB': ['خصوصيتك محفوظة:', null, 'Your privacy is safe:'],
  'c.p.note': ['التحليل كله يصير على جوالك، وما نرفع صورتك لأي مكان.', null, 'The whole analysis runs on your phone. Your picture is never uploaded.'],
  'c.p.cta': ['تمام، ابدأ التحليل', 'تمام، ابدئي التحليل', 'OK, start the analysis'],
  'c.p.wait': ['نفتح الكاميرا…', null, 'Opening the camera…'],
  'c.p.blurQ': ['تبي نغبّش ملامح وجهك؟', 'تبين نغبّش ملامح وجهك؟', 'Shall we blur your face?'],
  'c.p.blurD': ['نقيس وجهك بنفس الدقة، بس ما يبان واضح على الشاشة.', null, 'We measure it just as precisely. It just won’t show clearly on screen.'],
  'c.p.blurYes': ['إيه، غبّش وجهي', null, 'Yes, blur it'],
  'c.p.blurNo': ['لا، عادي', null, 'No, keep it clear'],
  'c.scan.title': ['تحليل عميق للوجه', null, 'In-depth face analysis'],
  'c.scan.step1': ['الخطوة الأولى', null, 'Step one'],
  'c.scan.step2': ['الخطوة الثانية', null, 'Step two'],
  'c.scan.step3': ['الخطوة الثالثة', null, 'Step three'],
  'c.sel.title': ['اختر النظارة', 'اختاري النظارة', 'Choose your glasses'],
  'c.sel.ok': ['تم التحليل بنجاح', null, 'Analysis complete'],
  'c.sel.face': ['وجهك {shape}', null, 'Your face: {shape}'],
  'c.sel.sorted': ['رتّبنا لك النظارات من الأنسب.', null, 'We sorted the frames, best for you first.'],
  'c.sel.again': ['تحليل من جديد', null, 'Analyse again'],
  'c.shape.oval': ['بيضاوي', null, 'oval'],
  'c.shape.round': ['دائري', null, 'round'],
  'c.shape.square': ['مربّع', null, 'square'],
  'c.shape.oblong': ['مستطيل', null, 'oblong'],
  'c.shape.heart': ['على شكل قلب', null, 'heart-shaped'],
  'c.shape.diamond': ['ماسي', null, 'diamond'],
  'c.shape.triangle': ['مثلث', null, 'triangular'],
  'c.m.perfect': ['متوافقة جداً', null, 'Great match'],
  'c.m.high': ['متوافقة', null, 'Good match'],
  'c.m.neutral': ['محايدة', null, 'Neutral'],
  'c.m.avoid': ['ما ننصحك فيها', null, 'Not for you'],
  'c.badge.optical': ['BLUE LIGHT', null, 'BLUE LIGHT'],
  'c.badge.sun': ['SUNGLASSES', null, 'SUNGLASSES'],
  'c.studio.title': ['تفاصيل النظارة', null, 'The frame'],
  'c.studio.page': ['صفحة المنتج', null, 'Product page'],
  'c.studio.change': ['غيّر النظارة', 'غيّري النظارة', 'Change glasses'],
  'c.studio.hint': ['📸 اضغط للتصوير', '📸 اضغطي للتصوير', '📸 Tap to take a photo'],
  'c.studio.snap': ['تصوير', null, 'Take a photo'],
  'c.studio.retake': ['إعادة', null, 'Retake'],
  'c.studio.share': ['شارك الصورة', 'شاركي الصورة', 'Share the photo'],
  'c.studio.live': ['الكاميرا شغالة', null, 'Camera on'],
  'c.studio.lost': ['ما نشوف وجهك', null, "We can't see your face"],
  'c.studio.note': ['التجربة تقريبية — المقاس من التحليل', null, 'The try-on is approximate. Your size comes from the analysis.'],
  'c.studio.why': ['ليش تناسبني؟', null, 'Why does it suit me?'],
  'c.studio.copy': ['انسخ الرابط', 'انسخي الرابط', 'Copy link'],
  'c.studio.copied': ['نسخنا الرابط', null, 'Link copied'],
  'c.studio.soldout': ['نفدت الكمية', null, 'Sold out'],
  'c.close': ['إغلاق', null, 'Close'],
  'c.g.title': ['الضمان الذهبي', null, 'Golden guarantee'],
  'c.g.desc': ['واثقين من تحليلنا. لو ماناسبتك النظارة، نرجع فلوسك كاملة', null, 'We trust our analysis. If the frame doesn’t suit you, we refund you in full.'],
  // «غلاف» (round 3, 2C+): the owner's copy (2026-12-17); the English kickers in Kiona are fixed in app/ui/cover.js
  'v.w.h': ['بنعطيك أنسب نظارة على وجهك', null, 'We’ll find the frame that suits your face best'],
  'v.w.cta': ['ابدأ التجربة المجانية', 'ابدئي التجربة المجانية', 'Start the free fitting'],
  'v.w.note': ['سارة تقول اكتبوا تجربة مجانية عشان يتحفّزون أكثر يجربونها، والله ما ندري هي صادقة ولا لا، بس مجانية كاملة ترا', null,
    'Sarah told us to write “free fitting” so you’d be keener to try it. Honestly, we can’t tell if she means it, but it really is completely free.'],
  'v.g.desc': ['ما ناسبتك؟ نرجّع لك فلوسك كاملة! ترا والله صدق نرجّع فلوسك كاملة بدون شروط! ما نسوقها عليك ⁦<3⁩', null,
    'Didn’t suit you? We refund you in full! Honestly, a full refund, no conditions. We’re not just saying it <3'],
  'v.p.body': ['ترا بكل الحالات محد بيشوف وجهك، لا إحنا ولا أي أحد ثاني، لأن التحليل كله يصير على جوالك وصورتك ما تطلع منه. بس احتياطًا تقدر تغبّش وجهك عشان تتطمّن.',
    'ترا بكل الحالات محد بيشوف وجهك، لا إحنا ولا أي أحد ثاني، لأن التحليل كله يصير على جوالك وصورتك ما تطلع منه. بس احتياطًا تقدرين تغبّشين وجهك عشان تتطمّنين.',
    'Nobody sees your face either way, not us and not anyone else: the whole analysis runs on your phone and your picture never leaves it. Still, you can blur it for peace of mind.'],
  'v.p.yes': ['غبّشه لاهنت', null, 'Blur it, please'],
  'v.s.shape': ['شكل وجهك', null, 'Face shape'],
  'v.s.size': ['مقاسك', null, 'Your size'],
  'v.s.picks': ['اللي يليق فيك', null, 'Your picks'],
  'v.s.picksN': ['{n} نظارات', null, '{n} frames'],
  'v.print.h': ['نطبع عددك…', null, 'Printing your issue…'],
  'v.print.d': ['ثواني ونطلع لك اللي يليق فيك', null, 'A few seconds and your picks are ready'],
  'v.c.title': ['ترتيب الأنسب لك', null, 'Your best fits, in order'],
  'v.c.cover': ['قصة الغلاف', null, 'Cover story'],
  'v.c.all': ['كل التشكيلة', null, 'The whole collection'],
  'v.c.less': ['أقل', null, 'Show less'],
  'v.c.save': ['احفظ ترتيب أفضل النظارات عليك', 'احفظي ترتيب أفضل النظارات عليك', 'Save the frames that suit you best'],
  'v.m.perfect': ['تناسبك جداً', null, 'Suits you best'],
  'v.m.high': ['تناسبك', null, 'Suits you'],
  'v.m.neutral': ['تمشي معك', null, 'Works for you'],
  'v.m.avoid': ['ما ننصحك فيها', null, 'Not for you'],
  'v.m.twins2': ['بلونين', null, 'In 2 colours'],
  'v.m.twinsN': ['{n} ألوان', null, 'In {n} colours'],
  'v.f.colour': ['اللون', null, 'Colour'],
  'v.f.perfect': ['تليق فيك مرّة', null, 'Made for your face'],
  'v.f.high': ['تليق فيك', null, 'It suits you'],
  'v.f.neutral': ['تمشي معك', null, 'It works for you'],
  'v.f.avoid': ['ما ننصحك فيها', null, 'Not the one for you'],
  'v.seal': ['ضمان', null, 'Refund'],
  'v.why.fit': ['مقاسها وشكلها قريبين من ملامح وجهك', null, 'Its size and shape sit close to your features'],
  'v.why.avoid': ['مقاسها ما يركب على وجهك زين', null, 'Its size doesn’t sit right on your face'],
  'v.why.wide': ['أعرض من مقاس وجهك', null, 'Wider than your face'],
  'v.why.narrow': ['أضيق من مقاس وجهك', null, 'Narrower than your face'],
  'v.a.closing': ['خلصنا يله بنرجعك على المتجر', null, 'All done, taking you back to the store'],
  'v.cv.line': ['وجه {shape} · مقاس {size}', null, '{shape} face · size {size}'],
  'v.cv.lineShape': ['وجه {shape}', null, '{shape} face'],
  'v.cv.lineSize': ['مقاس {size}', null, 'Size {size}'],
  'v.cv.share': ['شارك غلافك', 'شاركي غلافك', 'Share your cover'],
  'v.cv.save': ['احفظ الصورة', 'احفظي الصورة', 'Save the image'],
  'v.cv.alt': ['غلافك من تربل أوز', null, 'Your Triple O’s cover'],

  // ── §13.4 units (formatting helpers) ─────────────────────────────────────────────────────────
  'unit.mm': ['مم', null, 'mm'],
  'unit.cm': ['سم', null, 'cm'],
  'unit.sar': ['ر.س', null, 'SAR'],
});

// ── Engine hint → chip key (engine/quality.js HINT_PRIORITY codes) and chip priority (03 S3 + 03a §9) ──
export const HINT_KEY = Object.freeze({
  'no-face': 's3.noface', 'move-closer': 's3.far', 'move-back': 's3.close', 'more-light': 's3.dark',
  'light-behind-you': 's3.backlit', 'too-bright': 's3.bright', center: 's3.align', 'look-straight': 's3.yaw',
  'tilt-level': 's3.roll', 'chin-up': 's3.pitchDown', 'chin-down': 's3.pitchUp', 'open-eyes': 's3.eyes',
  'neutral-face': 's3.expression', 'hold-still': 's4.moving', multi: 's3.multi', occluded: 's3.occluded', height: 's3.height',
  'look-at-screen': 's3.lookScreen',
});
/** Highest first; only one chip is ever visible (03 §5.5). s3.align sits directly after multi (03a §9). */
export const CHIP_PRIORITY = Object.freeze(['s3.noface', 's3.multi', 's3.align', 's3.far', 's3.close', 's3.dark', 's3.backlit', 's3.bright',
  's3.height', 's3.yaw', 's3.roll', 's3.pitchUp', 's3.pitchDown', 's3.occluded', 's3.expression', 's3.eyes', 's3.lookScreen', 's4.moving', 's3.hold']);
/** Pick the one chip key to show for a list of engine hint codes (or null). */
export function chipFor(hints) {
  if (!hints || !hints.length) return null;
  const keys = new Set(hints.map((h) => HINT_KEY[h] || (STRINGS[h] ? h : null)).filter(Boolean));
  for (const k of CHIP_PRIORITY) if (keys.has(k)) return k;
  return null;
}
export const PERSONA_IDS = Object.freeze(['pearl', 'moon', 'tuwaiq', 'palm', 'sail', 'falcon', 'dune']);
export const SHAPE_TO_PERSONA = Object.freeze({ oval: 'pearl', round: 'moon', square: 'tuwaiq', oblong: 'palm', heart: 'sail', diamond: 'falcon', triangle: 'dune' });

// ── State ─────────────────────────────────────────────────────────────────────────────────────
let LANG = 'ar';
let GENDER = null;          // 'm' | 'f' | null   (له / لها — grammar only)
const listeners = new Set();

export const getLang = () => LANG;
export const getGender = () => GENDER;
export const dir = (lang = LANG) => (lang === 'ar' ? 'rtl' : 'ltr');
export function onLangChange(fn) { listeners.add(fn); return () => listeners.delete(fn); }
export function setLang(lang) {
  const next = lang === 'en' ? 'en' : 'ar';
  if (next === LANG) { applyDocumentLang(); return LANG; }
  LANG = next; applyDocumentLang();
  for (const fn of listeners) { try { fn(LANG); } catch (e) { /* listener errors never break the switch */ } }
  return LANG;
}
export function setGender(g) {
  const next = g === 'f' || g === 'm' ? g : null;
  if (next === GENDER) return GENDER;
  GENDER = next;
  for (const fn of listeners) { try { fn(LANG); } catch (e) { /* ignore */ } }
  return GENDER;
}
export function applyDocumentLang() {
  if (typeof document === 'undefined') return;
  const html = document.documentElement;
  html.lang = LANG; html.dir = dir();
}

// ── Formatting (03 §13.4): Western digits, ≤ 1 decimal for mm, en-dash ranges ─────────────────
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
/** Western digits always; at most `d` decimals, trailing zeros dropped. */
export function num(v, d = 1) {
  if (!isNum(v)) return '–';
  const k = 10 ** d, r = Math.round(v * k) / k;
  const s = d > 0 ? r.toFixed(d).replace(/\.?0+$/, '') : String(Math.round(v));
  return s === '-0' ? '0' : s;
}
export const fmt = Object.freeze({
  num,
  mm: (v, d = 1) => `${num(v, d)} ${t('unit.mm')}`,
  mmValue: (v, d = 1) => num(v, d),
  range: (a, b) => `${num(a, 0)}–${num(b, 0)}`,
  cm: (v) => `${num(v, 0)} ${t('unit.cm')}`,
  signed: (v, d = 0) => (isNum(v) ? (v > 0 ? `+${num(v, d)}` : num(v, d)) : '–'),
  tol: (v) => `±${num(v, 1)}`,
  price: (amount) => (isNum(amount) ? `${num(amount, Number.isInteger(amount) ? 0 : 2)} ${t('unit.sar')}` : ''),
  /** Price as HTML: the number isolated LTR; currency text fallback (the SAMA symbol asset is not in the repo). */
  priceHTML: (amount) => (isNum(amount) ? `<bdi dir="ltr" class="t-mono">${num(amount, Number.isInteger(amount) ? 0 : 2)}</bdi>&nbsp;${esc(t('unit.sar'))}` : ''),
  edition: (sec = Date.now() / 1000) => String((sec | 0) % 10000).padStart(4, '0'),
});

// ── ICU-lite plurals: {n, plural, =0 {…} zero {…} one {…} two {…} few {…} many {…} other {…}} ──
const pluralRules = {};
function pluralCat(n, lang) {
  const key = lang === 'ar' ? 'ar-SA' : 'en-US';
  try { pluralRules[key] ||= new Intl.PluralRules(key); return pluralRules[key].select(n); } catch { return n === 1 ? 'one' : 'other'; }
}
function formatPlurals(str, vars, lang) {
  let out = '', i = 0;
  while (i < str.length) {
    const open = str.indexOf('{', i);
    if (open < 0) { out += str.slice(i); break; }
    const m = /^\{\s*(\w+)\s*,\s*plural\s*,/.exec(str.slice(open));
    if (!m) { out += str.slice(i, open + 1); i = open + 1; continue; }
    out += str.slice(i, open);
    // find the matching close brace of the whole plural block
    let depth = 0, j = open;
    for (; j < str.length; j++) { if (str[j] === '{') depth++; else if (str[j] === '}') { depth--; if (depth === 0) break; } }
    const body = str.slice(open + m[0].length, j);
    const n = Number(vars?.[m[1]]);
    const options = {};
    const re = /\s*(=\d+|zero|one|two|few|many|other)\s*\{/g;
    let mm2;
    while ((mm2 = re.exec(body))) {
      let d = 1, k = re.lastIndex;
      for (; k < body.length && d > 0; k++) { if (body[k] === '{') d++; else if (body[k] === '}') d--; }
      options[mm2[1]] = body.slice(re.lastIndex, k - 1);
      re.lastIndex = k;
    }
    const exact = options[`=${n}`];
    const msg = exact ?? options[pluralCat(n, lang)] ?? options.other ?? '';
    out += msg.replace(/#/g, num(n, 0));
    i = j + 1;
  }
  return out;
}

// ── Lookup ───────────────────────────────────────────────────────────────────────────────────
let missingHandler = null;
export function onMissingKey(fn) { missingHandler = fn; }
function raw(key, lang = LANG, gender = GENDER) {
  const e = STRINGS[key];
  if (!e) { if (missingHandler) missingHandler(key); return key; }
  if (lang === 'en') return e[2];
  return gender === 'f' && e[1] != null ? e[1] : e[0];
}
function varString(v) {
  if (v == null) return '';
  if (typeof v === 'number') return num(v, 1);
  if (typeof v === 'object' && 'html' in v) return String(v.text ?? v.html.replace(/<[^>]*>/g, ''));
  return String(v);
}
function interpolate(str, vars, map) {
  return str.replace(/\{(\w+)\}/g, (_, name) => (vars && name in vars ? map(vars[name], name) : `{${name}}`));
}

/** The iris constant as printed (≤ 2 decimals, Western digits): 11.7 · 11.64 · 11.77. */
export function irisText(K) { return Number.isFinite(K) ? String(Math.round(K * 100) / 100) : '11.7'; }

/** Plain text. */
export function t(key, vars, opts = {}) {
  const lang = opts.lang || LANG, gender = opts.gender === undefined ? GENDER : opts.gender;
  let s = raw(key, lang, gender);
  if (s.includes(', plural,')) s = formatPlurals(s, vars, lang);
  return interpolate(s, vars, varString).replace(/\*\*(.+?)\*\*/g, '$1');
}

/** HTML escape without numeric entities (so the number isolation below never touches an entity). */
export function esc(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[c]));
}
/** A numeric run: "134–140", "±1.6", "31/45", "⌀11.7", "52 □ 18 140", "+4". Isolated as ONE LTR run so an en-dash
 *  or ± between numbers never reorders inside Arabic (03 §12.2 number isolation). */
const NUM_RUN = /[±+⌀−]?\d[\d.,]*(?:(?:\s?[–\-/×□:]\s?|\s)[±+⌀−]?\d[\d.,]*)*%?/g;
const SLOT_A = '', SLOT_B = '';
/** Escaped HTML with numeric runs isolated LTR (03 §12.2) and **bold** → <b>. {html} vars are inserted raw. */
export function tHTML(key, vars, opts = {}) {
  const lang = opts.lang || LANG, gender = opts.gender === undefined ? GENDER : opts.gender;
  let s = raw(key, lang, gender);
  if (s.includes(', plural,')) s = formatPlurals(s, vars, lang);
  const slots = [];
  s = interpolate(s, vars, (v) => {
    if (v && typeof v === 'object' && 'html' in v) { slots.push(String(v.html)); return SLOT_A + String.fromCharCode(0xE100 + slots.length - 1) + SLOT_B; }
    return varString(v);
  });
  let h = esc(s).replace(NUM_RUN, (m0) => `<bdi dir="ltr">${m0}</bdi>`);
  h = h.replace(/\*\*(.+?)\*\*/g, '<b>$1</b>');
  return h.replace(/(.)/g, (_, c) => slots[c.charCodeAt(0) - 0xE100]);
}
/** DocumentFragment (browser only). */
export function tNode(key, vars, opts) {
  const tpl = document.createElement('template');
  tpl.innerHTML = tHTML(key, vars, opts);
  return tpl.content;
}
/** Wrap arbitrary text as an isolated LTR run. */
export function bdi(text) {
  if (typeof document === 'undefined') return `<bdi dir="ltr">${esc(text)}</bdi>`;
  const b = document.createElement('bdi'); b.dir = 'ltr'; b.textContent = String(text); return b;
}
export const bdiHTML = (text) => `<bdi dir="ltr">${esc(text)}</bdi>`;
export const has = (key) => Object.prototype.hasOwnProperty.call(STRINGS, key);

/** Bind an element to a key: it re-translates on refreshI18n() (language or له/لها change). */
export function bind(el, key, vars, { attr = null } = {}) {
  if (!el) return el;
  if (attr) { el.dataset[`i18n${attr[0].toUpperCase()}${attr.slice(1)}`] = key; if (vars) el.dataset.i18nVars = JSON.stringify(vars); el.setAttribute(attr === 'aria' ? 'aria-label' : attr, t(key, vars)); return el; }
  el.dataset.i18n = key;
  if (vars) el.dataset.i18nVars = JSON.stringify(vars); else delete el.dataset.i18nVars;
  el.innerHTML = tHTML(key, vars);
  return el;
}
/** Re-translate every bound node under root. */
export function refreshI18n(root = typeof document !== 'undefined' ? document : null) {
  if (!root || !root.querySelectorAll) return;
  const vars = (el) => { try { return el.dataset.i18nVars ? JSON.parse(el.dataset.i18nVars) : undefined; } catch { return undefined; } };
  for (const el of root.querySelectorAll('[data-i18n]')) el.innerHTML = tHTML(el.dataset.i18n, vars(el));
  for (const el of root.querySelectorAll('[data-i18n-aria]')) el.setAttribute('aria-label', t(el.dataset.i18nAria, vars(el)));
  for (const el of root.querySelectorAll('[data-i18n-title]')) el.setAttribute('title', t(el.dataset.i18nTitle, vars(el)));
  for (const el of root.querySelectorAll('[data-i18n-placeholder]')) el.setAttribute('placeholder', t(el.dataset.i18nPlaceholder, vars(el)));
}

/** Persona helpers (03 §10). The engine may override the label (01b D6.4 beard) — render that verbatim. */
export function personaName(id, lang = LANG) { return has(`persona.${id}`) ? t(`persona.${id}`, null, { lang }) : null; }
export function personaLine(id) { return has(`persona.${id}.line`) ? t(`persona.${id}.line`) : null; }
export function personaReason(id) { return has(`persona.${id}.reason`) ? t(`persona.${id}.reason`) : null; }

/** Keys used by the placeholders' self-check and the tests. */
export const KEYS = Object.freeze(Object.keys(STRINGS));

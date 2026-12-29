// Page guard "guardPopups" (default ON since 0.3.15, owner decision; a block
// shows the toolbar dot and the popup offers "Allow pop-ups on this site";
// never on Twitch/YouTube/Kick). MAIN world, document_start, all frames, plus
// about:blank / srcdoc / blob: frames of ordinary sites.
// Blocks window.open() calls that come without a user gesture, a second
// window opened in the same gesture, and "popunders": a click on plain page
// content (not a link, button or form control) that opens another site.
// Since 2026-12-25 (blocking audit, step 3; docs/how-it-works.md) the same rules
// hold for every way that a page opens a window:
//   - a link with target=_blank that a script clicks, and a form with
//     target=_blank that a script sends;
//   - a click on an invisible link that lies over the page: the click does
//     nothing, and the layer lets the next one through;
//   - one click, one destination: a window to another site that a script opens
//     from a click on a link is not opened, or closed, when the link itself
//     opens. Next to a link with a new window of its own, in Chrome (one window
//     for each click), the ad's window shows the link instead;
//   - a link that gets another site and a new window while it is pressed keeps
//     its own address;
//   - the page itself goes to another site after a click on plain page content
//     that opened a window (the ad stays behind the new window): stopped;
//   - a window that opens empty (about:blank) and gets its address later: closed
//     when another site shows up in it. The worker decides that and the new page
//     closes itself (judgeEmpty, landedIn in src/general-background.js). This file
//     never hears which site it was: whatever comes here, the page can get;
//   - a window to a host whose pages the lists block: the browser stops the
//     page, and the guard closes the empty window. The worker reads the lists
//     (openedHost in src/general-background.js); the guard only asks.
// Not covered: a redirect without a click (log-ins and short links do that
// too), a click event that a script sends to a link outside the page, and a
// named target other than _blank. Each frame judges only its own gestures.
// Logins and share dialogs on the allowed list always open. Per-site override
// through the popup's feature list. Fail-open on any internal error.
// "Same site" (security review L-17) compares registrable domains: a.co.uk and
// evil.co.uk differ, so do x.github.io and y.github.io, svc1.a.run.app and
// svc2.a.run.app, and a.eu.org and b.eu.org. The data is a copy of the suffix
// sets of src/threat/psl.js, written by scripts/build-psl-subset.mjs, and
// siteOf() reads it as registrableDomain() there does (test/psl.test.js).
// Until 0.3.29 it was a small copy with a rule of thumb: live.com hid
// onedrive.live.com, the tenants of S3 and Cloud Run were one site, and
// a.shop.io and b.shop.io were two (audit of 0.3.28, MEDIUM-01). The
// suffix strings are read into tables at the first same-site check only,
// with the built-ins captured below, so a frame that opens no window pays
// for the text and nothing more. Clicks inside shadow DOM are judged by the
// real clicked node (composedPath).
// The page shares this JavaScript world, so the built-ins and getters the
// decision uses are captured when this file runs, before any page script
// (follow-up review: Array.prototype.some poisoning let popups through).
// Switch: flag "guardPopups" from src/settings/flags.js (read at use time).
// Wrapped in one function so the page sees no globals from this file (L-18).
(() => {
"use strict"; // the page cannot read this file's functions and objects off the call stack
const apply = Reflect.apply;
const sLower = String.prototype.toLowerCase;
const sSlice = String.prototype.slice;
const sLastIndexOf = String.prototype.lastIndexOf;
const sIndexOf = String.prototype.indexOf;
const sSplit = String.prototype.split;
const sTrim = String.prototype.trim;
const objCreate = Object.create;
const StringFn = String;
const URLCtor = typeof URL === "function" ? URL : null;
const urlGetter = (k) => {
  try {
    const d = URLCtor && Object.getOwnPropertyDescriptor(URLCtor.prototype, k);
    return d && typeof d.get === "function" ? d.get : null;
  } catch {
    return null;
  }
};
const urlProtocol = urlGetter("protocol");
const urlHostname = urlGetter("hostname");
const urlHref = urlGetter("href");
const dateNow = Date.now;
// The page can put getters and setters on Object.prototype and Array.prototype. So
// the guard's own objects have no prototype, a message is read by its own keys
// only, and a list grows without a plain write to an index.
const hasOwn = Object.prototype.hasOwnProperty;
const defineProp = Object.defineProperty;
const WeakSetCtor = WeakSet;
const wsHas = WeakSet.prototype.has;
const wsAdd = WeakSet.prototype.add;
const own = (o, key) => (o && typeof o === "object" && apply(hasOwn, o, [key]) ? o[key] : undefined);
const add = (list, value) => {
  defineProp(list, list.length, { __proto__: null, value, writable: true, enumerable: true, configurable: true });
};

function installPopupGuard(target) {
  // Destinations that legitimately open in a new window (sign-in, payment,
  // share dialogs). A host matches itself and its subdomains.
  const ALLOWED_DESTINATIONS = [
    "accounts.google.com", "login.microsoftonline.com", "login.live.com", "appleid.apple.com", "github.com", "gitlab.com",
    "paypal.com", "stripe.com", "checkout.stripe.com", "auth0.com", "okta.com",
    "facebook.com", "twitter.com", "x.com", "linkedin.com", "reddit.com", "pinterest.com", "t.me", "wa.me", "api.whatsapp.com",
  ];
  const INTERACTIVE = "a[href],button,input[type=button],input[type=submit],input[type=image],[role=button],[role=link],summary,select,label";
  // Controls too, for the rules that 0.3.35 brought (made links, forms, empty windows,
  // the page itself). window.open with an address was always refused from these.
  const MENU = "[role=menuitem],[role=menuitemcheckbox],[role=menuitemradio],[role=option]";
  // Copy of the suffix sets of src/threat/psl.js (generated, see above).
  const PSL = /*POPUP-PSL-START*/{"icann":"aa.no:gs;ac:com edu gov mil net org;ac.at:sth;ae:ac co gov mil net org sch;aero:accident-investigation accident-prevention aerobatic aeroclub aerodrome agents air-surveillance air-traffic-control aircraft airline airport airtraffic ambulance association author ballooning broker caa cargo catering certification championship charter civilaviation club conference consultant consulting control council crew design dgca educator emergency engine engineer entertainment equipment exchange express federation flight freight fuel gliding government groundhandling group hanggliding homebuilt insurance journal journalist leasing logistics magazine maintenance marketplace media microlight modelling navigation parachuting paragliding passenger-association pilot press production recreation repbody res research rotorcraft safety scientist services show skydiving software student taxi trader trading trainer union workinggroup works;af:com edu gov net org;ag:co com net nom org;ah.no:gs;ai:com net off org;aichi.jp:aisai ama anjo asuke chiryu chita fuso gamagori handa hazu hekinan higashiura ichinomiya inazawa inuyama isshiki iwakura kanie kariya kasugai kira kiyosu komaki konan kota mihama miyoshi nishio nisshin obu oguchi oharu okazaki owariasahi seto shikatsu shinshiro shitara tahara takahama tobishima toei togo tokai tokoname toyoake toyohashi toyokawa toyone toyota tsushima yatomi;ak.us:cc k12 lib;akershus.no:nes;akita.jp:akita daisen fujisato gojome hachirogata happou higashinaruse honjo honjyo ikawa kamikoani kamioka katagami kazuno kitaakita kosaka kyowa misato mitane moriyoshi nikaho noshiro odate oga ogata semboku yokote yurihonjo;al:com edu gov mil net org;al.us:cc k12 lib;am:co com commune net org;ao:co ed edu gov gv it og org pb;aomori.jp:aomori gonohe hachinohe hashikami hiranai hirosaki itayanagi kuroishi misawa mutsu nakadomari noheji oirase owani rokunohe sannohe shichinohe shingo takko towada tsugaru tsuruta;ar:bet com coop edu gob gov int mil musica mutual net org seg senasa tur;ar.us:cc k12 lib;arpa:e164 home in-addr ip6 iris uri urn;as:gov;as.us:cc k12 lib;at:ac co gv or;au:act asn com conf edu gov id net nsw nt org oz qld sa tas vic wa;aw:com;az:biz co com edu gov info int mil name net org pp pro;az.us:cc k12 lib;ba:com edu gov mil net org;bb:biz co com edu gov info net org store tv;bd:ac ai co com edu gov id info it mil net org sch tv;be:ac;bf:gov;bg:0 1 2 3 4 5 6 7 8 9 a b c d e f g h i j k l m n o p q r s t u v w x y z;bh:com edu gov net org;bi:co com edu or org;bj:africa agro architectes assur avocats co com eco econo edu info loisirs money net org ote restaurant resto tourism univ;bm:com edu gov net org;bn:com edu gov net org;bo:academia agro arte blog bolivia ciencia com cooperativa democracia deporte ecologia economia edu empresa gob ia indigena industria info int medicina mil movimiento musica natural net nombre noticias org patria plurinacional politica profesional pueblo revista salud tecnologia tksat transporte tv web wiki;br:9guacu abc adm adv agr aju am anani aparecida api app arq art ato b barueri belem bet bhz bib bio blog bmd boavista bsb campinagrande campinas caxias cim cng cnt com contagem coop coz cri cuiaba curitiba def des det dev ecn eco edu emp enf eng esp etc eti far feira flog floripa fm fnd fortal fot foz fst g12 geo ggf goiania gov gru ia imb ind inf jab jampa jdf joinville jor jus leg leilao lel log londrina macapa maceio manaus maringa mat med mil morena mp mus natal net niteroi nom not ntr odo ong org osasco palmas poa ppg pro psc psi pvh qsl radio rec recife rep ribeirao rio riobranco riopreto salvador sampa santamaria santoandre saobernardo saogonca seg sjc slg slz social sorocaba srv taxi tc tec teo the tmp trd tur tv udi vet vix vlog wiki xyz zlg;bs:com edu gov net org;bt:com edu gov net org;bu.no:gs;buskerud.no:nes;bw:ac agric co gov me net org shop;by:com gov mil of;bz:co com edu gov net org;ca:ab bc gc mb nb nf nl ns nt nu on pe qc sk yk;ca.us:cc k12 lib;cd:gov;chiba.jp:abiko asahi chonan chosei choshi chuo funabashi futtsu hanamigawa ichihara ichikawa ichinomiya inzai isumi kamagaya kamogawa kashiwa katori katsuura kimitsu kisarazu kozaki kujukuri kyonan matsudo midori mihama minamiboso mobara mutsuzawa nagara nagareyama narashino narita noda oamishirasato omigawa onjuku otaki sakae sakura shimofusa shirako shiroi shisui sodegaura sosa tako tateyama togane tohnosho tomisato urayasu yachimata yachiyo yokaichiba yokoshibahikari yotsukaido;ci:ac asso co com ed edu go gouv int net or org xn--aroport-bya;cl:co gob gov mil;cm:co com gov net;cn:ac ah bj com cq edu fj gd gov gs gx gz ha hb he hi hk hl hn jl js jx ln mil mo net nm nx org qh sc sd sh sn sx tj tw xj xn--55qx5d xn--io0a7i xn--od0alg xz yn zj;co:com edu gov mil net nom org;co.im:ltd plc;co.us:cc k12 lib;cr:ac co ed fi go or sa;ct.us:cc k12 lib;cu:com edu gob inf nat net org;cv:com edu id int net nome org publ;cw:com edu net org;cx:gov;cy:ac biz com ekloges gov ltd mil net org press pro tm;cz:gov;dc.us:cc k12 lib;de.us:cc;dm:co com edu gov net org;do:art com edu gob gov mil net org sld web;dz:art asso com edu gov net org pol soc tm;ec:abg adm agron arqt art bar chef com cont cpa cue dent dgn disco doc edu eng esm fin fot gal gob gov gye ibr info k12 lat loj med mil mktg mon net ntr odont org pro prof psic psiq pub rio rrpp sal tech tul tur uio vet xxx;edu.au:act catholic nsw nt qld sa tas vic wa;ee:aip com edu fie gov lib med org pri riik;eg:ac com edu eun gov info me mil name net org sci sport tv;ehime.jp:ainan honai ikata imabari iyo kamijima kihoku kumakogen masaki matsuno matsuyama namikata niihama ozu saijo seiyo shikokuchuo tobe toon uchiko uwajima yawatahama;es:com edu gob nom org;et:biz com edu gov info name net org;fi:aland;fj:ac biz com edu gov id info mil name net org pro;fl.us:cc k12 lib;fm:com edu net org;fm.no:gs;fr:asso avoues cci com gouv greta huissier-justice nom prd tm;fukui.jp:echizen eiheiji fukui ikeda katsuyama mihama minamiechizen obama ohi ono sabae sakai takahama tsuruga wakasa;fukuoka.jp:ashiya buzen chikugo chikuho chikujo chikushino chikuzen chuo dazaifu fukuchi hakata higashi hirokawa hisayama iizuka inatsuki kaho kasuga kasuya kawara keisen koga kurate kurogi kurume minami miyako miyama miyawaka mizumaki munakata nakagawa nakama nishi nogata ogori okagaki okawa oki omuta onga onojo oto saigawa sasaguri shingu shinyoshitomi shonai soeda sue tachiarai tagawa takata toho toyotsu tsuiki ukiha umi usui yamada yame yanagawa yukuhashi;fukushima.jp:aizubange aizumisato aizuwakamatsu asakawa bandai date fukushima furudono futaba hanawa higashi hirata hirono iitate inawashiro ishikawa iwaki izumizaki kagamiishi kaneyama kawamata kitakata kitashiobara koori koriyama kunimi miharu mishima namie nango nishiaizu nishigo okuma omotego ono otama samegawa shimogo shirakawa showa soma sukagawa taishin tamakawa tanagura tenei yabuki yamato yamatsuri yanaizu yugawa;ga.us:cc k12 lib;gd:edu gov;ge:com cyb edu gov llc net online org pvt school tnx;gg:co net org;gh:biz com edu gov mil net org;gi:com edu gov ltd mod org;gifu.jp:anpachi ena gifu ginan godo gujo hashima hichiso hida higashishirakawa ibigawa ikeda kakamigahara kani kasahara kasamatsu kawaue kitagata mino minokamo mitake mizunami motosu nakatsugawa ogaki sakahogi seki sekigahara shirakawa tajimi takayama tarui toki tomika wanouchi yamagata yaotsu yoro;gl:co com edu net org;gn:ac com edu gov net org;gov.au:qld sa tas vic wa;gov.br:ac al am ap ba ce df es go ma mg ms mt pa pb pe pi pr rj rn ro rr rs sc se sp to;gov.pl:ap griw ic is kmpsp konsulat kppsp kwp kwpsp mup mw oia oirm oke oow oschr oum pa pinb piw po pr psp psse pup rzgw sa sdn sko so sr starostwo ug ugim um umig upow uppo us uw uzs wif wiih winb wios witd wiw wkz wsa wskr wsse wuoz wzmiuw zp zpisdn;gp:asso com edu mobi net org;gr:com edu gov net org;gt:com edu gob ind mil net org;gu:com edu gov guam info net org web;gu.us:cc k12 lib;gunma.jp:annaka chiyoda fujioka higashiagatsuma isesaki itakura kanna kanra katashina kawaba kiryu kusatsu maebashi meiwa midori minakami naganohara nakanojo nanmoku numata oizumi ora ota shibukawa shimonita shinto showa takasaki takayama tamamura tatebayashi tomioka tsukiyono tsumagoi ueno yoshioka;gy:co com edu gov net org;hedmark.no:os valer xn--vler-qoa;hi.us:cc lib;hiroshima.jp:asaminami daiwa etajima fuchu fukuyama hatsukaichi higashihiroshima hongo jinsekikogen kaita kui kumano kure mihara miyoshi naka onomichi osakikamijima otake saka sera seranishi shinichi shobara takehara;hk:com edu gov idv net org xn--55qx5d xn--ciqpn xn--gmq050i xn--gmqw5a xn--io0a7i xn--lcvr32d xn--mk0axi xn--mxtq1m xn--od0alg xn--od0aq3b xn--tn0ag xn--uc0atv xn--uc0ay4a xn--wcvs22d xn--zf0avx;hl.no:gs;hm.no:gs;hn:com edu gob mil net org;hokkaido.jp:abashiri abira aibetsu akabira akkeshi asahikawa ashibetsu ashoro assabu atsuma bibai biei bifuka bihoro biratori chippubetsu chitose date ebetsu embetsu eniwa erimo esan esashi fukagawa fukushima furano furubira haboro hakodate hamatonbetsu hidaka higashikagura higashikawa hiroo hokuryu hokuto honbetsu horokanai horonobe ikeda imakane ishikari iwamizawa iwanai kamifurano kamikawa kamishihoro kamisunagawa kamoenai kayabe kembuchi kikonai kimobetsu kitahiroshima kitami kiyosato koshimizu kunneppu kuriyama kuromatsunai kushiro kutchan kyowa mashike matsumae mikasa minamifurano mombetsu moseushi mukawa muroran naie nakagawa nakasatsunai nakatombetsu nanae nanporo nayoro nemuro niikappu niki nishiokoppe noboribetsu numata obihiro obira oketo okoppe otaru otobe otofuke otoineppu oumu ozora pippu rankoshi rebun rikubetsu rishiri rishirifuji saroma sarufutsu shakotan shari shibecha shibetsu shikabe shikaoi shimamaki shimizu shimokawa shinshinotsu shintoku shiranuka shiraoi shiriuchi sobetsu sunagawa taiki takasu takikawa takinoue teshikaga tobetsu tohma tomakomai tomari toya toyako toyotomi toyoura tsubetsu tsukigata urakawa urausu uryu utashinai wakkanai wassamu yakumo yoichi;hordaland.no:os;hr:com from iz name;ht:adult art asso com coop edu firm gouv info med net org perso pol pro rel shop;hu:2000 agrar bolt casino city co erotica erotika film forum games hotel info ingatlan jogasz konyvelo lakas media news org priv reklam sex shop sport suli szex tm tozsde utazas video;hyogo.jp:aioi akashi ako amagasaki aogaki asago ashiya awaji fukusaki goshiki harima himeji ichikawa inagawa itami kakogawa kamigori kamikawa kasai kasuga kawanishi miki minamiawaji nishinomiya nishiwaki ono sanda sannan sasayama sayo shingu shinonsen shiso sumoto taishi taka takarazuka takasago takino tamba tatsuno toyooka yabu yashiro yoka yokawa;ia.us:cc k12 lib;ibaraki.jp:ami asahi bando chikusei daigo fujishiro hitachi hitachinaka hitachiomiya hitachiota ibaraki ina inashiki itako iwama joso kamisu kasama kashima kasumigaura koga miho mito moriya naka namegata oarai ogawa omitama ryugasaki sakai sakuragawa shimodate shimotsuma shirosato sowa suifu takahagi tamatsukuri tokai tomobe tone toride tsuchiura tsukuba uchihara ushiku yachiyo yamagata yawara yuki;id:ac ai biz co desa go kop mil my net or ponpes sch web xn--9tfky;id.us:cc k12 lib;ie:gov;il:ac co gov idf k12 muni net org;il.us:cc k12 lib;im:ac co com net org tt tv;in:5g 6g ac aero ai alumni am bank bihar biz business ca cn co com coop cs delhi dr edu er fin firm gen gov gujarat ind info int internet io me mil net nic org pg post pro res school travel tv ub uk up us;in.us:cc k12 lib;int:eu;io:co com edu gov mil net nom org;iq:com edu gov mil net org;ir:ac co gov id net org sch xn--mgba3a4f16a xn--mgba3a4fra;ishikawa.jp:anamizu hakui hakusan kaga kahoku kanazawa kawakita komatsu nakanoto nanao nomi nonoichi noto shika suzu tsubata tsurugi uchinada wajima;it:abr abruzzo ag agrigento al alessandria alto-adige altoadige an ancona andria-barletta-trani andria-trani-barletta andriabarlettatrani andriatranibarletta ao aosta-valley aosta aostavalley aoste ap aq ar arezzo ascoli-piceno ascolipiceno asti at av avellino ba balsan-sudtirol balsan-suedtirol balsan bari barletta-trani-andria barlettatraniandria bas basilicata belluno benevento bergamo bg bi biella bl bn bo bologna bolzano-altoadige bolzano bozen-sudtirol bozen-suedtirol bozen br brescia brindisi bs bt bulsan-sudtirol bulsan-suedtirol bulsan bz ca cagliari cal calabria caltanissetta cam campania campidano-medio campidanomedio campobasso carbonia-iglesias carboniaiglesias carrara-massa carraramassa caserta catania catanzaro cb ce cesena-forli cesenaforli ch chieti ci cl cn co como cosenza cr cremona crotone cs ct cuneo cz dell-ogliastra dellogliastra edu emilia-romagna emiliaromagna emr en enna fc fe fermo ferrara fg fi firenze florence fm foggia forli-cesena forlicesena fr friuli-v-giulia friuli-ve-giulia friuli-vegiulia friuli-venezia-giulia friuli-veneziagiulia friuli-vgiulia friuliv-giulia friulive-giulia friulivegiulia friulivenezia-giulia friuliveneziagiulia friulivgiulia frosinone fvg ge genoa genova go gorizia gov gr grosseto iglesias-carbonia iglesiascarbonia im imperia is isernia kr la-spezia laquila laspezia latina laz lazio lc le lecce lecco li lig liguria livorno lo lodi lom lombardia lombardy lt lu lucania lucca macerata mantova mar marche massa-carrara massacarrara matera mb mc me medio-campidano mediocampidano messina mi milan milano mn mo modena mol molise monza-brianza monza-e-della-brianza monza monzabrianza monzaebrianza monzaedellabrianza ms mt na naples napoli no novara nu nuoro og ogliastra olbia-tempio olbiatempio or oristano ot pa padova padua palermo parma pavia pc pd pe perugia pesaro-urbino pesarourbino pescara pg pi piacenza piedmont piemonte pisa pistoia pmn pn po pordenone potenza pr prato pt pu pug puglia pv pz ra ragusa ravenna rc re reggio-calabria reggio-emilia reggiocalabria reggioemilia rg ri rieti rimini rm rn ro roma rome rovigo sa salerno sar sardegna sardinia sassari savona si sic sicilia sicily siena siracusa so sondrio sp sr ss su sud-sardegna sudsardegna suedtirol sv ta taa taranto te tempio-olbia tempioolbia teramo terni tn to torino tos toscana tp tr trani-andria-barletta trani-barletta-andria traniandriabarletta tranibarlettaandria trapani trentin-sud-tirol trentin-sudtirol trentin-sued-tirol trentin-suedtirol trentino-a-adige trentino-aadige trentino-alto-adige trentino-altoadige trentino-s-tirol trentino-stirol trentino-sud-tirol trentino-sudtirol trentino-sued-tirol trentino-suedtirol trentino trentinoa-adige trentinoaadige trentinoalto-adige trentinoaltoadige trentinos-tirol trentinostirol trentinosud-tirol trentinosued-tirol trentinosuedtirol trentinsud-tirol trentinsudtirol trentinsued-tirol trentinsuedtirol trento treviso trieste ts turin tuscany tv ud udine umb umbria urbino-pesaro urbinopesaro va val-d-aosta val-daosta vald-aosta valle-aosta valle-d-aosta valle-daosta valleaosta valled-aosta valledaosta vallee-aoste vallee-d-aoste valleeaoste valleedaoste vao varese vb vc vda ve ven veneto venezia venice verbania verbano-cusio-ossola vercelli verona vi vibo-valentia vibovalentia vicenza viterbo vr vs vt vv xn--balsan-sdtirol-nsb xn--bozen-sdtirol-2ob xn--bulsan-sdtirol-nsb xn--cesena-forl-mcb xn--cesenaforl-i8a xn--forl-cesena-fcb xn--forlcesena-c8a xn--sdtirol-n2a xn--trentin-sd-tirol-rzb xn--trentin-sdtirol-7vb xn--trentino-sd-tirol-c3b xn--trentino-sdtirol-szb xn--trentinosd-tirol-rzb xn--trentinosdtirol-7vb xn--trentinsd-tirol-6vb xn--trentinsdtirol-nsb xn--valle-aoste-ebb xn--valle-d-aoste-ehb xn--valleaoste-e7a xn--valledaoste-ebb;iwate.jp:fudai fujisawa hanamaki hiraizumi hirono ichinohe ichinoseki iwaizumi iwate joboji kamaishi kanegasaki karumai kawai kitakami kuji kunohe kuzumaki miyako mizusawa morioka ninohe noda ofunato oshu otsuchi rikuzentakata shiwa shizukuishi sumita tanohata tono yahaba yamada;jan-mayen.no:gs;je:co net org;jo:agri ai com edu eng fm gov mil net org per phd sch tv;jp:ac ad aichi akita aomori chiba co ed ehime fukui fukuoka fukushima gifu go gr gunma hiroshima hokkaido hyogo ibaraki ishikawa iwate kagawa kagoshima kanagawa kawasaki kitakyushu kobe kochi kumamoto kyoto lg mie miyagi miyazaki nagano nagasaki nagoya nara ne niigata oita okayama okinawa or osaka saga saitama sapporo sendai shiga shimane shizuoka tochigi tokushima tokyo tottori toyama wakayama xn--0trq7p7nn xn--1ctwo xn--1lqs03n xn--1lqs71d xn--2m4a15e xn--32vp30h xn--4it168d xn--4it797k xn--4pvxs xn--5js045d xn--5rtp49c xn--5rtq34k xn--6btw5a xn--6orx2r xn--7t0a264c xn--8ltr62k xn--8pvr4u xn--c3s14m xn--d5qv7z876c xn--djrs72d6uy xn--djty4k xn--efvn9s xn--ehqz56n xn--elqq16h xn--f6qx53a xn--k7yn95e xn--kbrq7o xn--klt787d xn--kltp7d xn--kltx9a xn--klty5x xn--mkru45i xn--nit225k xn--ntso0iqx3a xn--ntsq17g xn--pssu33l xn--qqqt11m xn--rht27z xn--rht3d xn--rht61e xn--rny31h xn--tor131o xn--uist22h xn--uisz3g xn--uuwu58a xn--vgu402c xn--zbx025d yamagata yamaguchi yamanashi yokohama;k12.ma.us:chtr paroch pvt;kagawa.jp:ayagawa higashikagawa kanonji kotohira manno marugame mitoyo naoshima sanuki tadotsu takamatsu tonosho uchinomi utazu zentsuji;kagoshima.jp:akune amami hioki isa isen izumi kagoshima kanoya kawanabe kinko kouyama makurazaki matsumoto minamitane nakatane nishinoomote satsumasendai soo tarumizu yusui;kanagawa.jp:aikawa atsugi ayase chigasaki ebina fujisawa hadano hakone hiratsuka isehara kaisei kamakura kiyokawa matsuda minamiashigara miura nakai ninomiya odawara oi oiso sagamihara samukawa tsukui yamakita yamato yokosuka yugawara zama zushi;ke:ac co go info me mobi ne or sc;kg:com edu gov mil net org;kh:com edu gov net org;ki:biz com edu gov info net org;km:ass asso com coop edu gouv gov medecin mil nom notaires org pharmaciens prd presse tm veterinaire;kn:edu gov net org;kochi.jp:aki geisei hidaka higashitsuno ino kagami kami kitagawa kochi mihara motoyama muroto nahari nakamura nankoku nishitosa niyodogawa ochi okawa otoyo otsuki sakawa sukumo susaki tosa tosashimizu toyo tsuno umaji yasuda yusuhara;kp:com edu gov org rep tra;kr:ac ai busan chungbuk chungnam co daegu daejeon es gangwon go gwangju gyeongbuk gyeonggi gyeongnam hs incheon io it jeju jeonbuk jeonnam kg me mil ms ne or pe re sc seoul ulsan;ks.us:cc k12 lib;kumamoto.jp:amakusa arao aso choyo gyokuto kamiamakusa kikuchi kumamoto mashiki mifune minamata minamioguni nagasu nishihara oguni ozu sumoto takamori uki uto yamaga yamato yatsushiro;kw:com edu emb gov ind net org;ky:com edu net org;ky.us:cc k12 lib;kyoto.jp:ayabe fukuchiyama higashiyama ide ine joyo kameoka kamo kita kizu kumiyama kyotamba kyotanabe kyotango maizuru minami minamiyamashiro miyazu muko nagaokakyo nakagyo nantan oyamazaki sakyo seika tanabe uji ujitawara wazuka yamashina yawata;kz:com edu gov mil net org;la:com edu gov info int net org per;la.us:cc k12 lib;lb:com edu gov net org;lc:co com edu gov net org;lk:ac assn com edu gov grp hotel int ltd net ngo org sch soc web;lr:com edu gov net org;ls:ac biz co edu gov info net org sc;lt:gov;lv:asn com conf edu gov id mil net org;ly:com edu gov id med net org plc sch;ma:ac co gov net org press;ma.us:cc k12 lib;mc:asso tm;md.us:cc k12 lib;me:ac co edu gov its net org priv;me.us:cc k12 lib;mg:co com edu gov mil nom org prd;mi.us:ann-arbor cc cog dst eaton gen k12 lib mus tec washtenaw;mie.jp:asahi inabe ise kameyama kawagoe kiho kisosaki kiwa komono kumano kuwana matsusaka meiwa mihama minamiise misugi miyama nabari shima suzuka tado taiki taki tamaki toba tsu udono ureshino watarai yokkaichi;miyagi.jp:furukawa higashimatsushima ishinomaki iwanuma kakuda kami kawasaki marumori matsushima minamisanriku misato murata natori ogawara ohira onagawa osaki rifu semine shibata shichikashuku shikama shiogama shiroishi tagajo taiwa tome tomiya wakuya watari yamamoto zao;miyazaki.jp:aya ebino gokase hyuga kadogawa kawaminami kijo kitagawa kitakata kitaura kobayashi kunitomi kushima mimata miyakonojo miyazaki morotsuka nichinan nishimera nobeoka saito shiiba shintomi takaharu takanabe takazaki tsuno;mk:com edu gov inf name net org;ml:ac art asso com edu gouv gov info inst net org pr presse;mn:edu gov org;mn.us:cc k12 lib;mo:com edu gov net org;mo.us:cc k12 lib;more-og-romsdal.no:heroy sande;mr:gov;mr.no:gs;ms:com edu gov net org;ms.us:cc k12;mt:com edu net org;mt.us:cc k12 lib;mu:ac co com gov net or org;mv:aero biz com coop edu gov info int mil museum name net org pro;mw:ac biz co com coop edu gov int net org;mx:com edu gob net org;my:biz com edu gov mil name net org;mz:ac adv co edu gov mil net org;na:alt co com gov net org;nagano.jp:achi agematsu anan aoki asahi azumino chikuhoku chikuma chino fujimi hakuba hara hiraya iida iijima iiyama iizuna ikeda ikusaka ina karuizawa kawakami kiso kisofukushima kitaaiki komagane komoro matsukawa matsumoto miasa minamiaiki minamimaki minamiminowa minowa miyada miyota mochizuki nagano nagawa nagiso nakagawa nakano nozawaonsen obuse ogawa okaya omachi omi ookuwa ooshika otaki otari sakae sakaki saku sakuho shimosuwa shinanomachi shiojiri suwa suzaka takagi takamori takayama tateshina tatsuno togakushi togura tomi ueda wada yamagata yamanouchi yasaka yasuoka;nagasaki.jp:chijiwa futsu goto hasami hirado iki isahaya kawatana kuchinotsu matsuura nagasaki obama omura oseto saikai sasebo seihi shimabara shinkamigoto togitsu tsushima unzen;nara.jp:ando gose heguri higashiyoshino ikaruga ikoma kamikitayama kanmaki kashiba kashihara katsuragi kawai kawakami kawanishi koryo kurotaki mitsue miyake nara nosegawa oji ouda oyodo sakurai sango shimoichi shimokitayama shinjo soni takatori tawaramoto tenkawa tenri uda yamatokoriyama yamatotakada yamazoe yoshino;nc:asso nom;nc.tr:gov;nc.us:cc k12 lib;ne.us:cc k12 lib;nf:arts com firm info net other per rec store web;ng:com edu gov i mil mobi name net org sch;nh.us:cc k12 lib;ni:ac biz co com edu gob in info int mil net nom org web;niigata.jp:aga agano gosen itoigawa izumozaki joetsu kamo kariwa kashiwazaki minamiuonuma mitsuke muika murakami myoko nagaoka niigata ojiya omi sado sanjo seiro seirou sekikawa shibata tagami tainai tochio tokamachi tsubame tsunan uonuma yahiko yoita yuzawa;nj.us:cc k12 lib;nl.no:gs;nm.us:cc k12 lib;no:aa aarborte aejrie afjord agdenes ah aknoluokta akrehamn al alaheadju alesund algard alstahaug alta alvdal amli amot andasuolo andebu andoy ardal aremark arendal arna aseral asker askim askoy askvoll asnes audnedal aukra aure aurland aurskog-holand austevoll austrheim averoy badaddja bahcavuotna bahccavuotna baidar bajddar balat balestrand ballangen balsfjord bamble bardu barum batsfjord bearalvahki beardu beiarn berg bergen berlevag bievat bindal birkenes bjerkreim bjugn bodo bokn bomlo bremanger bronnoy bronnoysund brumunddal bryne bu budejju bygland bykle cahcesuolo davvenjarga davvesiida deatnu dep dielddanuorri divtasvuodna divttasvuotna donna dovre drammen drangedal drobak dyroy egersund eid eidfjord eidsberg eidskog eidsvoll eigersund elverum enebakk engerdal etne etnedal evenassi evenes evje-og-hornnes farsund fauske fedje fet fetsund fhs finnoy fitjar fjaler fjell fla flakstad flatanger flekkefjord flesberg flora floro fm folkebibl folldal forde forsand fosnes frana fredrikstad frogn froland frosta froya fuoisku fuossko fusa fylkesbibl fyresdal gaivuotna galsa gamvik gangaviika gaular gausdal giehtavuoatna gielda gildeskal giske gjemnes gjerdrum gjerstad gjesdal gjovik gloppen gol gran grane granvin gratangen grimstad grong grue gulen guovdageaidnu ha habmer hadsel hagebostad halden halsa hamar hamaroy hammarfeasta hammerfest hapmir haram hareid harstad hasvik hattfjelldal haugesund hemne hemnes hemsedal herad hitra hjartdal hjelmeland hl hm hobol hof hokksund hol hole holmestrand holtalen honefoss hornindal horten hoyanger hoylandet hurdal hurum hvaler hyllestad ibestad idrett inderoy iveland ivgu jan-mayen jessheim jevnaker jolster jondal jorpeland kafjord karasjohka karasjok karlsoy karmoy kautokeino kirkenes klabu klepp kommune kongsberg kongsvinger kopervik kraanghke kragero kristiansand kristiansund krodsherad krokstadelva kvafjord kvalsund kvam kvanangen kvinesdal kvinnherad kviteseid kvitsoy laakesvuemie lahppi langevag lardal larvik lavagis lavangen leangaviika lebesby leikanger leirfjord leirvik leka leksvik lenvik lerdal lesja levanger lier lierne lillehammer lillesand lindas lindesnes loabat lodingen lom loppa lorenskog loten lund lunner luroy luster lyngdal lyngen malatvuopmi malselv malvik mandal marker marnardal masfjorden masoy matta-varjjat meland meldal melhus meloy meraker midsund midtre-gauldal mil mjondalen mo-i-rana moareke modalen modum molde mosjoen moskenes moss mr muosat museum naamesjevuemie namdalseid namsos namsskogan nannestad naroy narviika narvik naustdal navuotna nedre-eiker nesna nesodden nesoddtangen nesseby nesset nissedal nittedal nl nord-aurdal nord-fron nord-odal norddal nordkapp nordre-land nordreisa nore-og-uvdal notodden notteroy nt odda of oksnes ol omasvuotna oppdal oppegard orkanger orkdal orland orskog orsta osen oslo osoyro osteroy ostre-toten overhalla ovre-eiker oyer oygarden oystre-slidre porsanger porsangu porsgrunn priv rade radoy rahkkeravju raholt raisa rakkestad ralingen rana randaberg rauma re rendalen rennebu rennesoy rindal ringebu ringerike ringsaker risor rissa rl roan rodoy rollag romsa romskog roros rost royken royrvik ruovat rygge salangen salat saltdal samnanger sandefjord sandnes sandnessjoen sandoy sarpsborg sauda sauherad sel selbu selje seljord sf siellak sigdal siljan sirdal skanit skanland skaun skedsmo skedsmokorset ski skien skierva skiptvet skjak skjervoy skodje slattum smola snaase snasa snillfjord snoasa sogndal sogne sokndal sola solund somna sondre-land songdalen sor-aurdal sor-fron sor-odal sor-varanger sorfold sorreisa sortland sorum spjelkavik spydeberg st stange stat stathelle stavanger stavern steigen steinkjer stjordal stjordalshalsen stokke stor-elvdal stord stordal storfjord strand stranda stryn sula suldal sund sunndal suohkan surnadal svalbard sveio svelvik sykkylven tana tananger time tingvoll tinn tjeldsund tjielte tjome tm tokke tolga tonsberg torsken tr trana tranby tranoy troandin trogstad tromsa tromso trondheim trysil tvedestrand tydal tynset tysfjord tysnes tysvar uenorge ullensaker ullensvang ulstein ulvik unjarga utsira va vaapste vadso vaga vagan vagsoy vaksdal valle vang vanylven vardo varggat varoy vefsn vega vegarshei vennesla verdal verran vestby vestnes vestre-slidre vestre-toten vestvagoy vevelstad vf vgs vik vikna vindafjord voagat volda voss vossevangen xn--andy-ira xn--asky-ira xn--aurskog-hland-jnb xn--avery-yua xn--bdddj-mrabd xn--bearalvhki-y4a xn--berlevg-jxa xn--bhcavuotna-s4a xn--bhccavuotna-k7a xn--bidr-5nac xn--bievt-0qa xn--bjddar-pta xn--blt-elab xn--bmlo-gra xn--bod-2na xn--brnny-wuac xn--brnnysund-m8ac xn--brum-voa xn--btsfjord-9za xn--davvenjrga-y4a xn--dnna-gra xn--drbak-wua xn--dyry-ira xn--eveni-0qa01ga xn--finny-yua xn--fjord-lra xn--fl-zia xn--flor-jra xn--frde-gra xn--frna-woa xn--frya-hra xn--ggaviika-8ya47h xn--gildeskl-g0a xn--givuotna-8ya xn--gjvik-wua xn--gls-elac xn--h-2fa xn--hamary-fya xn--hbmer-xqa xn--hcesuolo-7ya35b xn--hgebostad-g3a xn--hmmrfeasta-s4ac xn--hnefoss-q1a xn--hobl-ira xn--holtlen-hxa xn--hpmir-xqa xn--hyanger-q1a xn--hylandet-54a xn--indery-fya xn--jlster-bya xn--jrpeland-54a xn--karlsy-fya xn--karmy-yua xn--kfjord-iua xn--klbu-woa xn--koluokta-7ya57h xn--krager-gya xn--kranghke-b0a xn--krdsherad-m8a xn--krehamn-dxa xn--krjohka-hwab49j xn--ksnes-uua xn--kvfjord-nxa xn--kvitsy-fya xn--kvnangen-k0a xn--l-1fa xn--laheadju-7ya xn--langevg-jxa xn--ldingen-q1a xn--leagaviika-52b xn--lesund-hua xn--lgrd-poac xn--lhppi-xqa xn--linds-pra xn--loabt-0qa xn--lrdal-sra xn--lrenskog-54a xn--lt-liac xn--lten-gra xn--lury-ira xn--mely-ira xn--merker-kua xn--mjndalen-64a xn--mlatvuopmi-s4a xn--mli-tla xn--mlselv-iua xn--moreke-jua xn--mosjen-eya xn--mot-tla xn--msy-ula0h xn--mtta-vrjjat-k7af xn--muost-0qa xn--nmesjevuemie-tcba xn--nry-yla5g xn--nttery-byae xn--nvuotna-hwa xn--oppegrd-ixa xn--ostery-fya xn--osyro-wua xn--porsgu-sta26f xn--rady-ira xn--rdal-poa xn--rde-ula xn--rdy-0nab xn--rennesy-v1a xn--rhkkervju-01af xn--rholt-mra xn--risa-5na xn--risr-ira xn--rland-uua xn--rlingen-mxa xn--rmskog-bya xn--rros-gra xn--rskog-uua xn--rst-0na xn--rsta-fra xn--ryken-vua xn--ryrvik-bya xn--s-1fa xn--sandnessjen-ogb xn--sandy-yua xn--seral-lra xn--sgne-gra xn--skierv-uta xn--skjervy-v1a xn--skjk-soa xn--sknit-yqa xn--sknland-fxa xn--slat-5na xn--slt-elab xn--smla-hra xn--smna-gra xn--snase-nra xn--sndre-land-0cb xn--snes-poa xn--snsa-roa xn--sr-aurdal-l8a xn--sr-fron-q1a xn--sr-odal-q1a xn--sr-varanger-ggb xn--srfold-bya xn--srreisa-q1a xn--srum-gra xn--stjrdal-s1a xn--stjrdalshalsen-sqb xn--stre-toten-zcb xn--tjme-hra xn--tnsberg-q1a xn--trany-yua xn--trgstad-r1a xn--trna-woa xn--troms-zua xn--tysvr-vra xn--unjrga-rta xn--vads-jra xn--vard-jra xn--vegrshei-c0a xn--vestvgy-ixa6o xn--vg-yiab xn--vgan-qoa xn--vgsy-qoa0j xn--vre-eiker-k8a xn--vrggt-xqad xn--vry-yla5g xn--yer-zna xn--ygarden-p1a xn--ystre-slidre-ujb;nordland.no:bo heroy xn--b-5ga xn--hery-ira;nr:biz com edu gov info net org;nt.no:gs;nv.us:cc k12 lib;ny.us:cc k12 lib;nz:ac co cri geek gen govt health iwi kiwi maori mil net org parliament school xn--mori-qsa;of.no:gs;oh.us:cc k12 lib;oita.jp:beppu bungoono bungotakada hasama hiji himeshima hita kamitsue kokonoe kuju kunisaki kusu oita saiki taketa tsukumi usa usuki yufu;ok.us:cc k12 lib;okayama.jp:akaiwa asakuchi bizen hayashima ibara kagamino kasaoka kibichuo kumenan kurashiki maniwa misaki nagi niimi nishiawakura okayama satosho setouchi shinjo shoo soja takahashi tamano tsuyama wake yakage;okinawa.jp:aguni ginowan ginoza gushikami haebaru higashi hirara iheya ishigaki ishikawa itoman izena kadena kin kitadaito kitanakagusuku kumejima kunigami minamidaito motobu nago naha nakagusuku nakijin nanjo nishihara ogimi okinawa onna shimoji taketomi tarama tokashiki tomigusuku tonaki urasoe uruma yaese yomitan yonabaru yonaguni zamami;ol.no:gs;om:co com edu gov med museum net org pro;or.us:cc k12 lib;osaka.jp:abeno chihayaakasaka chuo daito fujiidera habikino hannan higashiosaka higashisumiyoshi higashiyodogawa hirakata ibaraki ikeda izumi izumiotsu izumisano kadoma kaizuka kanan kashiwara katano kawachinagano kishiwada kita kumatori matsubara minato minoh misaki moriguchi neyagawa nishi nose osakasayama sakai sayama sennan settsu shijonawate shimamoto suita tadaoka taishi tajiri takaishi takatsuki tondabayashi toyonaka toyono yao;oslo.no:gs;ostfold.no:valer;pa:abo ac com edu gob ing med net nom org sld;pa.us:cc k12 lib;pe:com edu gob mil net nom org;pf:com edu org;ph:com edu gov i mil net ngo org;pk:ac biz com edu fam gkp gob gog gok gop gos gov net org web;pl:agro aid atm augustow auto babia-gora bedzin beskidy bialowieza bialystok bielawa bieszczady biz boleslawiec bydgoszcz bytom cieszyn com czeladz czest dlugoleka edu elblag elk glogow gmina gniezno gorlice gov grajewo gsm ilawa info jaworzno jelenia-gora jgora kalisz karpacz kartuzy kaszuby katowice kazimierz-dolny kepno ketrzyn klodzko kobierzyce kolobrzeg konin konskowola kutno lapy lebork legnica lezajsk limanowa lomza lowicz lubin lukow mail malbork malopolska mazowsze mazury media miasta mielec mielno mil mragowo naklo net nieruchomosci nom nowaruda nysa olawa olecko olkusz olsztyn opoczno opole org ostroda ostroleka ostrowiec ostrowwlkp pc pila pisz podhale podlasie polkowice pomorskie pomorze powiat priv prochowice pruszkow przeworsk pulawy radom rawa-maz realestate rel rybnik rzeszow sanok sejny sex shop sklep skoczow slask slupsk sos sosnowiec stalowa-wola starachowice stargard suwalki swidnica swiebodzin swinoujscie szczecin szczytno szkola targi tarnobrzeg tgory tm tourism travel turek turystyka tychy ustka walbrzych warmia warszawa waw wegrow wielun wlocl wloclawek wodzislaw wolomin wroclaw zachpomor zagan zarow zgora zgorzelec;pn:co edu gov net org;pr:ac biz com edu est gov info isla name net org pro prof;pr.us:cc k12 lib;pro:aaa aca acct avocat bar cpa eng jur law med recht;ps:com edu gov net org plo sec;pt:com edu gov int net nome org publ;pw:gov;py:com coop edu gov mil net org;qa:com edu gov mil name net org sch;re:asso com;ri.us:cc lib;rl.no:gs;ro:arts com firm info nom nt org rec store tm www;rs:ac co edu gov in org;rw:ac co coop gov mil net org;sa:com edu gov med net org pub sch;saga.jp:ariake arita fukudomi genkai hamatama hizen imari kamimine kanzaki karatsu kashima kitagata kitahata kiyama kouhoku kyuragi nishiarita ogi omachi ouchi saga shiroishi taku tara tosu yoshinogari;saitama.jp:arakawa asaka chichibu fujimi fujimino fukaya hanno hanyu hasuda hatogaya hatoyama hidaka higashichichibu higashimatsuyama honjo ina iruma iwatsuki kamiizumi kamikawa kamisato kasukabe kawagoe kawaguchi kawajima kazo kitamoto koshigaya kounosu kuki kumagaya matsubushi minano misato miyashiro miyoshi moroyama nagatoro namegawa niiza ogano ogawa ogose okegawa omiya otaki ranzan ryokami saitama sakado satte sayama shiki shiraoka soka sugito toda tokigawa tokorozawa tsurugashima urawa warabi yashio yokoze yono yorii yoshida yoshikawa yoshimi;sb:com edu gov net org;sc:com edu gov net org;sc.us:cc k12 lib;sd:com edu gov info med net org tv;sd.us:cc lib;se:a ac b bd brand c d e f fh fhsk fhv g h i k komforb kommunalforbund komvux l lanbib m n naturbruksgymn o org p parti pp press r s t tm u w x y z;sf.no:gs;sg:com edu gov net org;sh:com gov mil net org;shiga.jp:aisho gamo higashiomi hikone koka konan kosei koto kusatsu maibara moriyama nagahama nishiazai notogawa omihachiman otsu ritto ryuoh takashima takatsuki torahime toyosato yasu;shimane.jp:akagi ama gotsu hamada higashiizumo hikawa hikimi izumo kakinoki masuda matsue misato nishinoshima ohda okinoshima okuizumo shimane tamayu tsuwano unnan yakumo yasugi yatsuka;shizuoka.jp:arai atami fuji fujieda fujikawa fujinomiya fukuroi gotemba haibara hamamatsu higashiizu ito iwata izu izunokuni kakegawa kannami kawanehon kawazu kikugawa kosai makinohara matsuzaki minamiizu mishima morimachi nishiizu numazu omaezaki shimada shimizu shimoda shizuoka susono yaizu yoshida;sk:org;sl:com edu gov net org;sn:art com edu gouv org univ;so:com edu gov me net org;ss:biz co com edu gov me net org sch;st:co com consulado edu embaixada mil net org principe saotome store;st.no:gs;sv:com edu gob org red;svalbard.no:gs;sx:gov;sy:com edu gov mil net org;sz:ac co org;telemark.no:bo xn--b-5ga;th:ac co go in mi net or;tj:biz co com edu go gov int mil name net nic org test web;tl:gov;tm:co com edu gov mil net nom org;tm.no:gs;tn:com ens fin gov ind info intl mincom nat net org perso tourism;tn.us:cc k12 lib;to:com edu gov mil net org;tochigi.jp:ashikaga bato haga ichikai iwafune kaminokawa kanuma karasuyama kuroiso mashiko mibu moka motegi nasu nasushiobara nikko nishikata nogi ohira ohtawara oyama sakura sano shimotsuke shioya takanezawa tochigi tsuga ujiie utsunomiya yaita;tokushima.jp:aizumi anan ichiba itano kainan komatsushima matsushige mima minami miyoshi mugi nakagawa naruto sanagochi shishikui tokushima wajiki;tokyo.jp:adachi akiruno akishima aogashima arakawa bunkyo chiyoda chofu chuo edogawa fuchu fussa hachijo hachioji hamura higashikurume higashimurayama higashiyamato hino hinode hinohara inagi itabashi katsushika kita kiyose kodaira koganei kokubunji komae koto kouzushima kunitachi machida meguro minato mitaka mizuho musashimurayama musashino nakano nerima ogasawara okutama ome oshima ota setagaya shibuya shinagawa shinjuku suginami sumida tachikawa taito tama toshima;tottori.jp:chizu hino kawahara koge kotoura misasa nanbu nichinan sakaiminato tottori wakasa yazu yonago;toyama.jp:asahi fuchu fukumitsu funahashi himi imizu inami johana kamiichi kurobe nakaniikawa namerikawa nanto nyuzen oyabe taira takaoka tateyama toga tonami toyama unazuki uozu yamada;tr:av bbs bel biz com dr edu gen gov info k12 kep mil name nc net org pol tel tsk tv web;tr.no:gs;tt:biz co com edu gov info mil name net org pro;tw:club com ebiz edu game gov idv mil net org;tx.us:cc k12 lib;tz:ac co go hotel info me mil mobi ne or sc tv;ua:cherkassy cherkasy chernigov chernihiv chernivtsi chernovtsy ck cn com cr crimea cv dn dnepropetrovsk dnipropetrovsk donetsk dp edu gov if in ivano-frankivsk kh kharkiv kharkov kherson khmelnitskiy khmelnytskyi kiev kirovograd km kr kropyvnytskyi krym ks kv kyiv lg lt lugansk luhansk lutsk lv lviv mk mykolaiv net nikolaev od odesa odessa org pl poltava rivne rovno rv sb sebastopol sevastopol sm sumy te ternopil uz uzhgorod uzhhorod vinnica vinnytsia vn volyn yalta zakarpattia zaporizhzhe zaporizhzhia zhitomir zhytomyr zp zt;ug:ac co com edu go gov mil ne or org sc us;uk:ac co gov ltd me net nhs org plc police sch;us:ak al ar as az ca co ct dc de dni fl ga gu hi ia id il in isa ks ky la ma md me mi mn mo ms mt nc nd ne nh nj nm nsn nv ny oh ok or pa pr ri sc sd tn tx ut va vi vt wa wi wv wy;ut.us:cc k12 lib;uy:com edu gub mil net org;uz:co com net org;va.no:gs;va.us:cc k12 lib;vc:com edu gov mil net org;ve:arts bib co com e12 edu emprende firm gob gov ia info int mil net nom org rar rec store tec web;vestfold.no:sande;vf.no:gs;vg:edu;vi:co com k12 net org;vi.us:cc k12 lib;vn:ac ad ai angiang ap bacgiang backan baclieu bacninh baria-vungtau bentre binhdinh binhduong binhphuoc binhthuan biz camau cantho caobang com daklak daknong danang dienbien dongnai dongthap edu gialai gov hagiang haiduong haiphong hanam hanoi hatinh haugiang health hoabinh hue hungyen id info int io khanhhoa kiengiang kontum laichau lamdong langson laocai longan namdinh name net nghean ninhbinh ninhthuan on org phutho phuyen pro quangbinh quangnam quangngai quangninh quangtri soctrang sonla tayninh thaibinh thainguyen thanhhoa thanhphohochiminh thuathienhue tiengiang travinh tuyenquang vinhlong vinhphuc yenbai;vt.us:cc k12 lib;vu:com edu net org;wa.us:cc k12 lib;wakayama.jp:arida aridagawa gobo hashimoto hidaka hirogawa inami iwade kainan kamitonda katsuragi kimino kinokawa kitayama koya koza kozagawa kudoyama kushimoto mihama misato nachikatsuura shingu shirahama taiji tanabe wakayama yuasa yura;wi.us:cc k12 lib;ws:com edu gov net org;wv.us:cc;wy.us:cc k12 lib;xn--4dbrk0ce:xn--4dbgdty6c xn--5dbhl8d xn--8dbq2a xn--hebda8b;xn--90a3ac:xn--80au xn--90azh xn--c1avg xn--d1at xn--o1ac xn--o1ach;xn--j6w193g:xn--55qx5d xn--gmqw5a xn--mxtq1m xn--od0alg xn--uc0atv xn--wcvs22d;xn--mre-og-romsdal-qqb.no:sande xn--hery-ira;xn--o3cw4h:xn--12c1fe0br xn--12cfi8ixb8l xn--12co0c3b4eva xn--h3cuzk1di xn--m3ch0j3a xn--o3cyx2a;xn--stfold-9xa.no:xn--vler-qoa;yamagata.jp:asahi funagata higashine iide kahoku kaminoyama kaneyama kawanishi mamurogawa mikawa murayama nagai nakayama nanyo nishikawa obanazawa oe oguni ohkura oishida sagae sakata sakegawa shinjo shirataka shonai takahata tendo tozawa tsuruoka yamagata yamanobe yonezawa yuza;yamaguchi.jp:abu hagi hikari hofu iwakuni kudamatsu mitou nagato oshima shimonoseki shunan tabuse tokuyama toyota ube yuu;yamanashi.jp:chuo doshi fuefuki fujikawa fujikawaguchiko fujiyoshida hayakawa hokuto ichikawamisato kai kofu koshu kosuge minami-alps minobu nakamichi nanbu narusawa nirasaki nishikatsura oshino otsuki showa tabayama tsuru uenohara yamanakako yamanashi;ye:com edu gov mil net org;za:ac agric alt co edu gov grondar law mil net ngo nic nis nom org school tm web;zm:ac biz co com edu gov info mil net org sch;zw:ac co gov mil org","priv":"ac:drr feedback forms sch zz;academy:official;accesspoint.s3-global.amazonaws.com:mrap;addr.tools:dyn;adobeaemcloud.com:dev;af-south-1.amazonaws.com:emrappui-prod emrnotebooks-prod emrstudio-prod execute-api s3-accesspoint s3-object-lambda s3-website s3;af-south-1.on.aws:airflow lambda-url transfer-webapp;ag:obj;agentlab.page:hosting;agentlab.run:hosting;ai:airoapp framer kiloapps litng relumesite uwu;airflow.amazonaws.com:af-south-1 ap-east-1 ap-northeast-1 ap-northeast-2 ap-northeast-3 ap-south-1 ap-south-2 ap-southeast-1 ap-southeast-2 ap-southeast-3 ap-southeast-4 ap-southeast-5 ap-southeast-7 ca-central-1 ca-west-1 eu-central-1 eu-central-2 eu-north-1 eu-south-1 eu-south-2 eu-west-1 eu-west-2 eu-west-3 il-central-1 me-central-1 me-south-1 sa-east-1 us-east-1 us-east-2 us-west-1 us-west-2;am:2na radio;amazonaws.com:compute-1 compute elb s3-1 s3-ap-east-1 s3-ap-northeast-1 s3-ap-northeast-2 s3-ap-northeast-3 s3-ap-south-1 s3-ap-southeast-1 s3-ap-southeast-2 s3-ca-central-1 s3-eu-central-1 s3-eu-north-1 s3-eu-west-1 s3-eu-west-2 s3-eu-west-3 s3-external-1 s3-fips-us-gov-east-1 s3-fips-us-gov-west-1 s3-me-south-1 s3-sa-east-1 s3-us-east-2 s3-us-gov-east-1 s3-us-gov-west-1 s3-us-west-1 s3-us-west-2 s3-website-ap-northeast-1 s3-website-ap-southeast-1 s3-website-ap-southeast-2 s3-website-eu-west-1 s3-website-sa-east-1 s3-website-us-east-1 s3-website-us-gov-west-1 s3-website-us-west-1 s3-website-us-west-2 s3 us-east-1;amazonaws.com.cn:compute elb;amba.host:app cdn fn go;ap-east-1.amazonaws.com:emrappui-prod emrnotebooks-prod emrstudio-prod execute-api s3-accesspoint s3-object-lambda s3-website s3;ap-east-1.on.aws:airflow lambda-url transfer-webapp;ap-east-2.on.aws:transfer-webapp;ap-northeast-1.amazonaws.com:analytics-gateway emrappui-prod emrnotebooks-prod emrstudio-prod execute-api s3-accesspoint s3-object-lambda s3-website s3;ap-northeast-1.on.aws:airflow lambda-url transfer-webapp;ap-northeast-2.amazonaws.com:analytics-gateway emrappui-prod emrnotebooks-prod emrstudio-prod execute-api s3-accesspoint s3-object-lambda s3-website s3;ap-northeast-2.on.aws:airflow lambda-url transfer-webapp;ap-northeast-3.amazonaws.com:emrappui-prod emrnotebooks-prod emrstudio-prod execute-api s3-accesspoint s3-object-lambda s3-website s3;ap-northeast-3.on.aws:airflow lambda-url transfer-webapp;ap-south-1.amazonaws.com:analytics-gateway emrappui-prod emrnotebooks-prod emrstudio-prod execute-api s3-accesspoint s3-object-lambda s3-website s3;ap-south-1.on.aws:airflow lambda-url transfer-webapp;ap-south-2.amazonaws.com:emrappui-prod emrnotebooks-prod emrstudio-prod execute-api s3-accesspoint s3-object-lambda s3-website s3;ap-south-2.on.aws:airflow transfer-webapp;ap-southeast-1.amazonaws.com:analytics-gateway emrappui-prod emrnotebooks-prod emrstudio-prod execute-api s3-accesspoint s3-object-lambda s3-website s3;ap-southeast-1.on.aws:airflow lambda-url transfer-webapp;ap-southeast-2.amazonaws.com:analytics-gateway emrappui-prod emrnotebooks-prod emrstudio-prod execute-api s3-accesspoint s3-object-lambda s3-website s3;ap-southeast-2.on.aws:airflow lambda-url transfer-webapp;ap-southeast-3.amazonaws.com:emrappui-prod emrnotebooks-prod emrstudio-prod execute-api s3-accesspoint s3-object-lambda s3-website s3;ap-southeast-3.on.aws:airflow lambda-url transfer-webapp;ap-southeast-4.amazonaws.com:emrappui-prod emrnotebooks-prod emrstudio-prod execute-api s3-accesspoint s3-object-lambda s3-website s3;ap-southeast-4.on.aws:airflow transfer-webapp;ap-southeast-5.amazonaws.com:execute-api s3-accesspoint s3-deprecated s3-object-lambda s3-website s3;ap-southeast-5.on.aws:airflow transfer-webapp;ap-southeast-6.on.aws:transfer-webapp;ap-southeast-7.on.aws:airflow transfer-webapp;app:abasthan agent37 agilevibes aiven aiwebinfra base44 beget blacktops botdash brainerce brave claude clerk clerkstage cloudflare cloudzyro clusterz codepen codigate convex corespeed crbts csb developer e2b easypanel edgecompute encr expo fastedge flutterflow foundable framer frmr gadget getadri github glideos hackclub hasura hosted hostney lambforge loginline loop32 lovable luyani magicpatterns medusajs messerli meticulous-preview miren mocha modelence mysoftr mythex neolo netlify ngrok-free ngrok noop northflank nyat on-fleek onakuru ondigitalocean one9x onhercules plurabase pplx puter pymaia replit retool rigaway rocketpreview run shiptoday simularbox sliplane snowflake softr spawnbase sprites staticrun statikcms streamlit strw telebit thefusebase typedream uk upsun vercel vesence wal wasmer web windsurf withamp wnext zeabur zerops;apple:int;appspot.com:r;army:dns v6;arraylake.app:apps;asia:cloudns daemon dix;aspirethemes.com:sites;at:123webseite 12hp 2ix 4 4lima dnshome futurecms futurehosting futuremailing lima-city my myspreadshop priv;atlassian-3p-us-gov-mod.com:shared;atlassian-3p.com:shared;atlassian-isolated-3p.com:shared;atoms.world:pub;awenusercontent.com:frame;aws-cloud9.af-south-1.amazonaws.com:webview-assets;aws-cloud9.ap-east-1.amazonaws.com:webview-assets;aws-cloud9.ap-northeast-1.amazonaws.com:webview-assets;aws-cloud9.ap-northeast-2.amazonaws.com:webview-assets;aws-cloud9.ap-northeast-3.amazonaws.com:webview-assets;aws-cloud9.ap-south-1.amazonaws.com:webview-assets;aws-cloud9.ap-southeast-1.amazonaws.com:webview-assets;aws-cloud9.ap-southeast-2.amazonaws.com:webview-assets;aws-cloud9.ca-central-1.amazonaws.com:webview-assets;aws-cloud9.eu-central-1.amazonaws.com:webview-assets;aws-cloud9.eu-north-1.amazonaws.com:webview-assets;aws-cloud9.eu-south-1.amazonaws.com:webview-assets;aws-cloud9.eu-west-1.amazonaws.com:webview-assets;aws-cloud9.eu-west-2.amazonaws.com:webview-assets;aws-cloud9.eu-west-3.amazonaws.com:webview-assets;aws-cloud9.il-central-1.amazonaws.com:webview-assets;aws-cloud9.me-south-1.amazonaws.com:webview-assets;aws-cloud9.sa-east-1.amazonaws.com:webview-assets;aws-cloud9.us-east-1.amazonaws.com:webview-assets;aws-cloud9.us-east-2.amazonaws.com:webview-assets;aws-cloud9.us-west-1.amazonaws.com:webview-assets;aws-cloud9.us-west-2.amazonaws.com:webview-assets;axarnet.cloud:es-1;azurestaticapps.net:1 2 3 4 5 6 7 centralus eastasia eastus2 westeurope westus2;azurewebsites.net:australiacentral-01 australiacentral2-01 australiaeast-01 australiasoutheast-01 austriaeast-01 belgiumcentral-01 brazilsouth-01 brazilsoutheast-01 canadacentral-01 canadaeast-01 centralindia-01 centralus-01 centraluseuap-01 chilecentral-01 denmarkeast-01 eastasia-01 eastasiastage-01 eastus-01 eastus2-01 eastus2euap-01 eastus3-01 francecentral-01 francesouth-01 germanynorth-01 germanywestcentral-01 indiasouthcentral-01 indonesiacentral-01 israelcentral-01 israelnorthwest-01 italynorth-01 japaneast-01 japanwest-01 jioindiacentral-01 jioindiawest-01 koreacentral-01 koreasouth-01 malaysiawest-01 mexicocentral-01 newzealandnorth-01 northcentralus-01 northcentralusstage-01 northeastus5-01 northeurope-01 norwayeast-01 norwaywest-01 p polandcentral-01 qatarcentral-01 southafricanorth-01 southafricawest-01 southcentralus-01 southcentralus2-01 southeastasia-01 southeastus5-01 southindia-01 spaincentral-01 swedencentral-01 swedensouth-01 switzerlandnorth-01 switzerlandwest-01 taiwannorth-01 taiwannorthwest-01 uaecentral-01 uaenorth-01 uksouth-01 ukwest-01 westcentralus-01 westeurope-01 westindia-01 westus-01 westus2-01 westus3-01;ba:rs;bar:resolve;basketball:aus nz;be:123website cloudns my myspreadshop transurl webhosting;bedrock-agentcore.ap-northeast-1.amazonaws.com:consent-portal;bedrock-agentcore.ap-northeast-2.amazonaws.com:consent-portal;bedrock-agentcore.ap-south-1.amazonaws.com:consent-portal;bedrock-agentcore.ap-south-2.amazonaws.com:consent-portal;bedrock-agentcore.ap-southeast-1.amazonaws.com:consent-portal;bedrock-agentcore.ap-southeast-2.amazonaws.com:consent-portal;bedrock-agentcore.ap-southeast-5.amazonaws.com:consent-portal;bedrock-agentcore.ap-southeast-7.amazonaws.com:consent-portal;bedrock-agentcore.ca-central-1.amazonaws.com:consent-portal;bedrock-agentcore.eu-central-1.amazonaws.com:consent-portal;bedrock-agentcore.eu-north-1.amazonaws.com:consent-portal;bedrock-agentcore.eu-south-1.amazonaws.com:consent-portal;bedrock-agentcore.eu-south-2.amazonaws.com:consent-portal;bedrock-agentcore.eu-west-1.amazonaws.com:consent-portal;bedrock-agentcore.eu-west-2.amazonaws.com:consent-portal;bedrock-agentcore.eu-west-3.amazonaws.com:consent-portal;bedrock-agentcore.sa-east-1.amazonaws.com:consent-portal;bedrock-agentcore.us-east-1.amazonaws.com:consent-portal;bedrock-agentcore.us-east-2.amazonaws.com:consent-portal;bedrock-agentcore.us-gov-west-1.amazonaws.com:consent-portal;bedrock-agentcore.us-west-1.amazonaws.com:consent-portal;bedrock-agentcore.us-west-2.amazonaws.com:consent-portal;beebyte.io:paas;beebyteapp.io:sekd1;berlin:ddns;bg:barsy;biz:activetrail cloud-ip cloudns dscloud dyndns for-better for-more for-some for-the furry jozi mmafan myftp no-ip orx selfip webhop;biz.ng:co dl go lg on;bn:co;box:sail;br:tche;brave.app:s;brave.dev:s;brave.io:s;brendly.ba:shop;brendly.hr:shop;brendly.rs:shop;bs:we;bubble.io:cdn;build:frmr path shiptoday v0 windsurf;builders:cloudsite;business:co;by:mediatech;bz:gsj mydns za;ca:awdev barsy box co myspreadshop no-ip onid;ca-central-1.amazonaws.com:emrappui-prod emrnotebooks-prod emrstudio-prod execute-api s3-accesspoint-fips s3-accesspoint s3-fips s3-object-lambda s3-website s3;ca-central-1.on.aws:airflow lambda-url transfer-webapp;ca-west-1.amazonaws.com:emrappui-prod emrnotebooks-prod emrstudio-prod execute-api s3-accesspoint-fips s3-accesspoint s3-fips s3-object-lambda s3-website s3;ca-west-1.on.aws:airflow transfer-webapp;canva.site:my;canvasite.cn:my;case:sav;cc:ccwu cleverapps cloud-ip cloudns csx ec eu fantasyleague ftpaccess game-server gu hidns loc localhost myphotos pvf scrapping sryze twmail uk us;cd:bot cc ee l;cdn77.net:r;cdn77.org:c rsc;ch:123website 12hp 2ix 4lima cloudns dnsking firenet gotdns lima-city linkyard-cloud myspreadshop square7;channelsdvr.net:u;ci:kz us xyz;cl:cloudns;claudeusercontent.com:frame;cldmail.ru:hb;clever-cloud.com:services;cloud:antagonist begetcdn codara convex dnshome elementor emergent hercules host hostney hstgr infusion-ai jele jote jotelulu keliweb kuleuven laravel linkyard magentosite matlab observablehq on-rancher online-server oxa primetel ravendb servebolt statics trafficplex unison-services urown vapor voorloper zap;cloud9.af-south-1.amazonaws.com:vfs webview-assets;cloud9.ap-east-1.amazonaws.com:vfs webview-assets;cloud9.ap-northeast-1.amazonaws.com:vfs webview-assets;cloud9.ap-northeast-2.amazonaws.com:vfs webview-assets;cloud9.ap-northeast-3.amazonaws.com:vfs webview-assets;cloud9.ap-south-1.amazonaws.com:vfs webview-assets;cloud9.ap-southeast-1.amazonaws.com:vfs webview-assets;cloud9.ap-southeast-2.amazonaws.com:vfs webview-assets;cloud9.ca-central-1.amazonaws.com:vfs webview-assets;cloud9.eu-central-1.amazonaws.com:vfs webview-assets;cloud9.eu-north-1.amazonaws.com:vfs webview-assets;cloud9.eu-south-1.amazonaws.com:vfs webview-assets;cloud9.eu-west-1.amazonaws.com:vfs webview-assets;cloud9.eu-west-2.amazonaws.com:vfs webview-assets;cloud9.eu-west-3.amazonaws.com:vfs webview-assets;cloud9.il-central-1.amazonaws.com:vfs;cloud9.me-south-1.amazonaws.com:vfs webview-assets;cloud9.sa-east-1.amazonaws.com:vfs webview-assets;cloud9.us-east-1.amazonaws.com:vfs webview-assets;cloud9.us-east-2.amazonaws.com:vfs webview-assets;cloud9.us-west-1.amazonaws.com:vfs webview-assets;cloud9.us-west-2.amazonaws.com:vfs webview-assets;cloudflare.net:cdn;cloudflareanycast.net:cdn;cloudflarecn.net:cdn;cloudflareglobal.net:cdn;cloudjiffy.net:fra1-de west1-us;cloudplatform.fi:fi;cloudscale.ch:cust;club:barsy cloudns jele;cn:canva-apps canva-code khsj myqnapcloud;co:carrd crd firewalledreplit hidns leadpages lpages mazeusercontent mypi otap repl supabase umso;co.il:mytabit ravpage tabitorder;co.kr:ipdisk;co.uk:barsy barsyonline myspreadshop nh-serv no-ip;code.com:builder dev-builder stg-builder;codes:owo;com:0emm 180r 1cooldns 3utilities 4u a2hosted abrdns adobeaemcloud africa aivencloud alibabacloudcs amazonlightsail amplifyapp appmedo apps-1and1 appspacehosted appspaceusercontent appspot atlassian-3p-us-gov-mod atlassian-3p atlassian-isolated-3p atmeta auiusercontent authgear-staging authgearapps awsapprunner awsapps awsglobalaccelerator balena-devices barsycenter barsyonline base44-sandbox bbroot bigscoots-staging blogdns blogspot blogsyte boutir bplaced br builtwithdark bumbleshrimp cafjs canva-apps canva-hosted-embed canvacode cdn77-storage cechire cf-ipfs ciscofreak claudeusercontent cloudflare-ipfs cn co codespot cprapid cpserver cursorusercontent customer-oci cutveysites damnserver dattolocal dattorelay dattoweb ddnsfree ddnsgeek ddnsguru ddnsking de deployagent deus-canvas devinapps digitaloceanspaces discordsays discordsez ditchyourip dnsabr dnsalias dnsdojo dnsiskinky doesntexist dojin dontexist doomdns dopaas drayddns dreamhosters drive-platform dsmynas durumis dyn-o-saur dynalias dyndns-at-home dyndns-at-work dyndns-blog dyndns-free dyndns-home dyndns-ip dyndns-mail dyndns-office dyndns-pics dyndns-remote dyndns-server dyndns-web dyndns-wiki dyndns-work dynns dynuddns dynuhosting elasticbeanstalk encoreapi est-a-la-maison est-a-la-masion est-le-patron est-mon-blogueur eu eu1-plenit familyds fastly-edge fastly-terrarium fastvps-server firebaseapp firewall-gateway fldrv forgeblocks framercanvas framersandbox freebox-os freeboxos freemyip freshasite from-ak from-al from-ar from-ca from-ct from-dc from-de from-fl from-ga from-hi from-ia from-id from-il from-in from-ks from-ky from-ma from-md from-mi from-mn from-mo from-ms from-mt from-nc from-nd from-ne from-nh from-nj from-nm from-nv from-oh from-ok from-or from-pa from-pr from-ri from-sc from-sd from-tn from-tx from-ut from-va from-vt from-wa from-wi from-wv from-wy gcorecdn geekgalaxy gentapps gentlentapis getmyip giize githubusercontent gleeze googleapis googlecode gotdns gotpantheon gr grayjayleagues hatenablog hatenadiary health-carereform hercules-dev herokuapp hk hobby-site homelinux homesecuritymac homesecuritypc homeunix hosted-by-files hostedpi hotelwithflight html2site iamallama ip-ddns is-a-anarchist is-a-blogger is-a-bookkeeper is-a-bulls-fan is-a-caterer is-a-chef is-a-conservative is-a-cpa is-a-cubicle-slave is-a-democrat is-a-designer is-a-doctor is-a-financialadvisor is-a-geek is-a-green is-a-guru is-a-hard-worker is-a-hunter is-a-landscaper is-a-lawyer is-a-liberal is-a-libertarian is-a-llama is-a-musician is-a-nascarfan is-a-nurse is-a-painter is-a-personaltrainer is-a-photographer is-a-player is-a-republican is-a-rockstar is-a-socialist is-a-student is-a-teacher is-a-techie is-a-therapist is-an-accountant is-an-actor is-an-actress is-an-anarchist is-an-artist is-an-engineer is-an-entertainer is-certified is-gone is-into-anime is-into-cars is-into-cartoons is-into-games is-leet is-not-certified is-slick is-uberleet is-with-theband isa-geek isa-hockeynut issmarterthanyou it jdevcloud jpn kasserver kgdrop kozow la1-plenit ladesk likes-pie likescandy linodeobjects live-website localtonet logoip loseyourip lovableproject lpusercontent lutrausercontent magicpatternsapp messwithdns metaaiusercontent meteorapp mex miniserver miovisionusercontent mochausercontent modelscape mwcloudnonprod myactivedirectory myasustor mycloudnas mydatto mydbserver mydobiss myiphost mynascloud myoxypages myqnapcloud mysecuritycamera myshopblocks myshopify myspreadshop mytabit mytuleap myvnc myxclade neat-url net-freaks nfshost ninjaneer-sites oaiusercontent on-aptible on-forge on-vapor onhomemade onmajoriso onrender onthewifi ooguy operaunite oraclecloudapps oraclegovcloudapps orsites outsystemscloud ownprovider pagespeedmobilizer paywhirl pgfog phronsandbox phronusercontent pivohosting pixolino playstation-cloud pleskns point2this polyspace postman-echo prairielearn-user-content pythonanywhere qa2 qbuser qualifioapp qualyhqpartner qualyhqportal quicksytes quipelements rackmaze readthedocs-hosted remotewd reservd rhcloud rice-labs routingthecloud ru sa sakuratan sakuraweb same-app same-preview saves-the-whales securitytactics selfip sells-for-less sells-for-u servebbs servebeer servecounterstrike serveexchange serveftp servegame servehalflife servehttp servehumour serveirc servemp3 servep2p servepics servequake servesarcasm shipstatic shopitsite siiites simple-url simplesite smushcdn space-to-rent stackhero-network strapiapp streak-link streaklinks streakusercontent streamlitapp stufftoread subsc-pay taveusercontent teaches-yoga temp-dns theworkpc thingdustdata townnews-staging try-snowplow trycloudflare tuleap-partners uk unusualperson upsunapp us us1-plenit visordeploy vivenushop vultrobjects w-corp-staticblitz w-credentialless-staticblitz w-staticblitz webadorsite webspace-host wiredbladehosting withgoogle withyoutube wixsite wixstudio woltlab-demo wordsmithmcpcontent workisboring wpdevcloud wpenginepowered wphostedmail wpmucdn writesthisblog x0 xtooldevice yolasite za ztna-dingtalk;com.au:myspreadshop;com.br:simplesite;com.tw:mymailer;community:myforum nog ravendb;company:mybox;contentproxy9.cz:rsc;convex.cloud:ap-southeast-2 ca-central-1 eu-west-1 us-east-1;convex.site:ap-southeast-2 ca-central-1 eu-west-1 us-east-1;cool:de elementor;core.windows.net:blob file web;cosidns.de:dyn;crm.dev:aa ab ac ad ae af ci d pa pb pc pd pe pf w wa wb wc wd we wf;csb.app:preview;customer-oci.com:oci ocp ocs;cv:co dev store;cx:assessments ath calculators cloudns funnels info paynow quizzes researched tests;cz:co e4 pdaspace realm;dappnode.io:dyndns;databricksapps.com:aws azure gcp;databricksapps.us:aws-gov;datadetect.com:demo instance;ddnss.de:dyn dyndns;de:123webseite 12hp 2ix 4lima barsy bplaced bwcloud-os-instance co com community-pro ddnss ddnssec diskussionsbereich dnshome dnsupdater dyn-berlin dyn-ip24 dynamisches-dns dyndns1 dyndnssec firewall-gateway frusky fuettertdasnetz git-repos goip gov heimdns home-webserver home64 in-berlin in-brb in-butter in-dsl in-vpn internet-dns ipv64 iservschule isteingeek istmein keymachine l-o-g-i-n lcube-server lebtimnetz leitungsen lima-city logoip mein-iserv my-gateway my-router my myhome-server myspreadshop rub ruhr-uni-bochum schuldock schulplattform schulserver spdns square7 srvdns svn-repos taifun-dns test-iserv traeumtgerade virtual-user virtualuser webspaceconfig xenonconnect xn--gnstigbestellen-zvb xn--gnstigliefern-wob;deno.net:sandbox;design:bss graphic;dev:abyme barsy bearblog botdash brave codepen deno-staging deno digicompute draftbit erp fly gateway githubpreview grebedoc hrsn inbrowser is-a-fullstack is-a-good is-a is-cool is-not-a iserv lancert lcl lclstage localplayer loginline louped lp mediatech mocha-sandbox modx myaddr ngrok-free ngrok onamp pagelemon pages panel payload platter-app r2 reliantlabs reliantpreview replit runcontainers runkeg shipo smithbox stg stgstage threadedstack uncld vercel vivenushop webhare wolkie workers xmit;devs.ai:apps;direct:libp2p;diy:discourse;dk:123hjemmeside biz co firm myspreadshop reg store;dogado.eu:jelastic;dualstack.af-south-1.amazonaws.com:s3-accesspoint s3-website s3;dualstack.ap-east-1.amazonaws.com:s3-accesspoint s3;dualstack.ap-northeast-1.amazonaws.com:s3-accesspoint s3-website s3;dualstack.ap-northeast-2.amazonaws.com:s3-accesspoint s3-website s3;dualstack.ap-northeast-3.amazonaws.com:s3-accesspoint s3-website s3;dualstack.ap-south-1.amazonaws.com:s3-accesspoint s3-website s3;dualstack.ap-south-2.amazonaws.com:s3-accesspoint s3-website s3;dualstack.ap-southeast-1.amazonaws.com:s3-accesspoint s3-website s3;dualstack.ap-southeast-2.amazonaws.com:s3-accesspoint s3-website s3;dualstack.ap-southeast-3.amazonaws.com:s3-accesspoint s3-website s3;dualstack.ap-southeast-4.amazonaws.com:s3-accesspoint s3-website s3;dualstack.ap-southeast-5.amazonaws.com:s3-accesspoint s3-website s3;dualstack.ca-central-1.amazonaws.com:s3-accesspoint-fips s3-accesspoint s3-fips s3-website s3;dualstack.ca-west-1.amazonaws.com:s3-accesspoint-fips s3-accesspoint s3-fips s3-website s3;dualstack.eu-central-1.amazonaws.com:s3-accesspoint s3-website s3;dualstack.eu-central-2.amazonaws.com:s3-accesspoint s3-website s3;dualstack.eu-north-1.amazonaws.com:s3-accesspoint s3;dualstack.eu-south-1.amazonaws.com:s3-accesspoint s3-website s3;dualstack.eu-south-2.amazonaws.com:s3-accesspoint s3-website s3;dualstack.eu-west-1.amazonaws.com:s3-accesspoint s3-website s3;dualstack.eu-west-2.amazonaws.com:s3-accesspoint s3;dualstack.eu-west-3.amazonaws.com:s3-accesspoint s3-website s3;dualstack.il-central-1.amazonaws.com:s3-accesspoint s3-website s3;dualstack.me-central-1.amazonaws.com:s3-accesspoint s3-website s3;dualstack.me-south-1.amazonaws.com:s3-accesspoint s3;dualstack.sa-east-1.amazonaws.com:s3-accesspoint s3-website s3;dualstack.us-east-1.amazonaws.com:s3-accesspoint-fips s3-accesspoint s3-fips s3-website s3;dualstack.us-east-2.amazonaws.com:s3-accesspoint-fips s3-accesspoint s3-fips s3-website s3;dualstack.us-gov-east-1.amazonaws.com:s3-accesspoint-fips s3-accesspoint s3-fips s3-website s3;dualstack.us-gov-west-1.amazonaws.com:s3-accesspoint-fips s3-accesspoint s3-fips s3-website s3;dualstack.us-west-1.amazonaws.com:s3-accesspoint-fips s3-accesspoint s3-fips s3-website s3;dualstack.us-west-2.amazonaws.com:s3-accesspoint-fips s3-accesspoint s3-fips s3-website s3;dyndns.org:go home;ec:base official;education:co;elasticbeanstalk.com:af-south-1 ap-east-1 ap-northeast-1 ap-northeast-2 ap-northeast-3 ap-south-1 ap-south-2 ap-southeast-1 ap-southeast-2 ap-southeast-3 ap-southeast-4 ap-southeast-5 ap-southeast-6 ap-southeast-7 ca-central-1 ca-west-1 eu-central-1 eu-central-2 eu-north-1 eu-south-1 eu-south-2 eu-west-1 eu-west-2 eu-west-3 il-central-1 me-central-1 me-south-1 sa-east-1 us-east-1 us-east-2 us-gov-east-1 us-gov-west-1 us-west-1 us-west-2;elastx.net:jls-sto1 jls-sto2 jls-sto3;email:intouch;emergentagent.com:preview;emf.camp:at;encoway.cloud:eu;encr.app:frontend;enscaled.us:phx;enter.pro:prod;erp.dev:web;es:123miweb myspreadshop;estate:compute;eu:barsy cloudns deuxfleurs directwp dnshome nxa prvw spdns transurl;eu-central-1.amazonaws.com:analytics-gateway emrappui-prod emrnotebooks-prod emrstudio-prod execute-api s3-accesspoint s3-object-lambda s3-website s3;eu-central-1.on.aws:airflow lambda-url transfer-webapp;eu-central-2.amazonaws.com:emrappui-prod emrnotebooks-prod emrstudio-prod execute-api s3-accesspoint s3-object-lambda s3-website s3;eu-central-2.on.aws:airflow transfer-webapp;eu-north-1.amazonaws.com:emrappui-prod emrnotebooks-prod emrstudio-prod execute-api s3-accesspoint s3-object-lambda s3-website s3;eu-north-1.on.aws:airflow lambda-url transfer-webapp;eu-south-1.amazonaws.com:emrappui-prod emrnotebooks-prod emrstudio-prod execute-api s3-accesspoint s3-object-lambda s3-website s3;eu-south-1.on.aws:airflow lambda-url transfer-webapp;eu-south-2.amazonaws.com:emrappui-prod emrnotebooks-prod emrstudio-prod execute-api s3-accesspoint s3-object-lambda s3-website s3;eu-south-2.on.aws:airflow transfer-webapp;eu-west-1.amazonaws.com:analytics-gateway emrappui-prod emrnotebooks-prod emrstudio-prod execute-api s3-accesspoint s3-deprecated s3-object-lambda s3-website s3;eu-west-1.on.aws:airflow lambda-url transfer-webapp;eu-west-2.amazonaws.com:emrappui-prod emrnotebooks-prod emrstudio-prod execute-api s3-accesspoint s3-object-lambda s3-website s3;eu-west-2.on.aws:airflow lambda-url transfer-webapp;eu-west-3.amazonaws.com:emrappui-prod emrnotebooks-prod emrstudio-prod execute-api s3-accesspoint s3-object-lambda s3-website s3;eu-west-3.on.aws:airflow lambda-url transfer-webapp;eu.org:al asso at au be bg ca cd ch cn cy cz de dk edu ee es fi fr gr hr hu ie il in int is it jp kr lt lu lv me mk mt my net ng nl no nz pl pt ro ru se si sk tr uk us;evennode.com:eu-1 eu-2 eu-3 eu-4 us-1 us-2 us-3 us-4;events:co koobin;evervault.app:relay;evervault.dev:relay;expo.app:on staging;fan:mkm;fast:space view;fastly.net:freetls map;fastlylb.net:map;fbsbx.com:apps;fedoraproject.org:cloud;fi:123kotisivu dy iki kapsi myspreadshop xn--hkkinen-5wa;financial:co;firenet.ch:svc;firewalledreplit.co:id;flow.ch:appengine;fm:radio user;fo:co com;forgerock.io:id;fr:123siteweb aeroport avocat chambagri chirurgiens-dentistes-en-france chirurgiens-dentistes dedibox experts-comptables fbx-os fbxos freebox-os freeboxos goupile kdns medecin myspreadshop notaires on-web pharmacien port veterinaire ynh;free:xport;fun:ms vicp yicp zicp;funkfeuer.at:wien;futurecms.at:ex in;games:pley sheezy;gay:pages;gdn:cnpy;ge:ddns;gg:botdash kaas panel stackit;global:appwrite;goog:cloud translate usercontent;gov-ncloudstorage.com:kr-private kr;gov.scot:service;gov.uk:api campaign service;gr:barsy simplesite;grok.bot:apps pages;group:discourse;gv.vc:d;gw:nx;health:hra;her.name:forgot;here.io:is;herokuapp.com:compute;hf.space:static;his.name:forgot;hk:inc ltd;home-webserver.de:dyn;hooc.me:seprox;host:bolt cloudaccess easypanel emergent fastvps freesite gadget half iserv jele lifedb myfast tempurl voati wp2 wpmudev xport;hosted-by-previder.com:paas;hosteur.com:rag-cloud-ch rag-cloud;hosting:opencraft;hosting-cluster.nl:site;hrsn.net:vps;ht:rt;icp0.io:raw;icp1.io:raw;id:e zone;ie:myspreadshop;ik-server.com:jcloud-ver-jpc jcloud;il-central-1.amazonaws.com:emrappui-prod emrnotebooks-prod emrstudio-prod execute-api s3-accesspoint s3-object-lambda s3-website s3;il-central-1.on.aws:airflow transfer-webapp;in:barsy cloudns indevs supabase web;info:barrel-of-knowledge barrell-of-knowledge barsy cloudns dnsupdate dvrcam dynamic-dns dyndns for-our forumz groks-the groks-this here-for-more ilovecollege knowsitall mayfirst mittwald mittwaldserver no-ip nsupdate selfip typo3server v-info webhop;ing:lumi;int.apple:cloud;interhostsolutions.be:cloud;io:2038 apigee azurecontainer b-data barsy basicserver beagleboard bitbucket bluebite boxfuse brave browsersafetymark bubbleapps cleverapps cloudbeesusercontent ctfd darklang dedyn definima drive-platform editorx edugit fh-muenster gitbook github gitlab hasura-app here-apps hostyhosting hypernode icp0 icp1 jele keenetic kiloapps kleap loginline lolipop mailerpage mo-siemens moonscale musician myaddr myrdbx ngrok on-k3s on-rio pantheonsite pstmn qcx qoto qzz readthedocs resindevice sandcats stolos subscribepage telebit terramind tickets utwente vaporcloud virtualserver webflow webflowtest webthings wixstudio wz;ir:arvanedge vistablog;it:123homepage 16-b 32-b 64-b dnshome ibxos iliadboxos myspreadshop syncloud;je:of;jelastic.cloud:vip;jelastic.com:demo;jenv-aruba.cloud:it1;jp:0am 0g0 0j0 0t0 2-d angry babyblue babymilk backdrop bambina bitter blush bona boo boy boyfriend but buyshop candypop capoo catfood cheap chicappa chillout chips chowder chu ciao cocotte coolblog cranky crap cutegirl daa daynight deca deci digick eek egoism fakefur fashionstore fem flier flop floppy fool frenchkiss girlfriend girly gloomy gonna greater hacca halfmoon handcrafted hateblo hatenablog hatenadiary heavy her hiho hippy holy hungry icurus itigo jeez jellybean kawaiishop kikirara kill kilo kuron littlestar lolipopmc lolitapunk lomo lovepop lovesick main matrix mimoza mods mond mongolian moo mydns namaste netgamers nikita nobushi noor nyanta o0o0 oops parallel parasite pecori peewee penne pepper perma pgw pigboat pinoko punyu pupu pussycat pya raindrop rdy readymade rgr rulez sadist saloon sblo schoolbus secret skr staba stripper sub sunnyday supersale tank theshop thick tonkotsu uh-oh under undo upper usercontent velvet verse versus vivian watson weblike websozai whitesnow wjg xii zombie;k2.cloud:elastic s3 website;keliweb.cloud:cs;kg:ae fj fs tz us xx;kr:c-om c01 eliv-api eliv-cdn eliv-dns mmv vki zzo;krd:co edu;kuleuven.be:ezproxy;kz:jcloud;la:bnr;lair.io:apps;layerbase.tech:app;lc:oy;leg.br:ac al am ap ba ce df es go ma mg ms mt pa pb pe pi pr rj rn ro rr rs sc se sp to;liara.run:iran;limo:eth;link:canva cyon dweb eth faable frmr inbrowser joinmc keenetic myfritz mypep;linode.com:members nodebalancer;linodeusercontent.com:ip;live:aem ewp hlx spheron;localcert.dev:user;lol:omg;lovable.app:auth;lp.dev:api objects;lu:123website;massivegrid.com:paas;mcdir.ru:vps;md:ir;me:barsy brasilia c66 craft ddns diskstation dnsfor dscloud edgestack filegear-sg filegear grok hopto i234 loginto lohmus mcdir mybox myds nohost noip opencloud soundcast synology tcp4 usercontent vp4 webhop xwx;me-central-1.amazonaws.com:emrappui-prod emrnotebooks-prod emrstudio-prod execute-api s3-accesspoint s3-object-lambda s3-website s3;me-central-1.on.aws:airflow transfer-webapp;me-south-1.amazonaws.com:emrappui-prod emrnotebooks-prod emrstudio-prod execute-api s3-accesspoint s3-object-lambda s3-website s3;me-south-1.on.aws:airflow lambda-url transfer-webapp;media:framer;menu:barsy barsyonline;metacentrum.cz:cloud custom;meteorapp.com:eu;mistral.run:apps cloud;mn:nyc;mobi:barsy dscloud;modelence.app:cloud sandbox;moe:pride;mp:ju;ms:minisite;mx-central-1.on.aws:transfer-webapp;myjino.ru:hosting landing spectrum vps;mynetname.net:sn;mythic-beasts.com:caracal customer fentiger lynx ocelot oncilla onza sphinx vs x yali;myxclade.com:api;nabu.casa:ui;name:ispmanager keenetic;navy:dns v6;ncloudstorage.com:kr-naver-dev kr-naver kr-private kr;ne.jp:gehirn ivory mail-box mints mokuren opal sakura sumomo topaz;neen.it:jc;net:adobeaemcloud adobeio-static adobeioruntime akadns akamai-staging akamai akamaiedge-staging akamaiedge akamaihd-staging akamaihd akamaiorigin-staging akamaiorigin akamaized-staging akamaized alwaysdata apps-1and1 appudo at-band-camp azure-api azure-mobile azureedge azurefd azurestaticapps azurewebsites barsy bg5 blackbaudcdn blogdns boomla botdash bounceme bplaced broke-it buyshouses casacam cdn-edges cdn77-ssl channelsdvr clickrising cloudaccess cloudapp cloudflare cloudfront cloudfunctions cloudjiffy cloudycluster community-pro ctfcloud dattolocal ddns-ip ddns de5 debian definima deno dns-cloud dns-dynamic dnsalias dnsdojo dnsup does-it dontexist dsmynas dynalias dynathome dynu dynuddns dynv6 eating-organic edgekey-staging edgekey edgesuite-staging edgesuite endofinternet entrypages familyds fastlylb feste-ip firewall-gateway from-az from-co from-la from-ny gb gets-it ggff grafana-dev ham-radio-op heteml hicam homeftp homeip homelinux homeunix hu icp in-dsl in-the-band in-vpn in iobb ipifony ipv64 is-a-chef is-a-geek isa-geek jp keyword-on kicks-ass kinghost knx-server krellian live-on localcert localto luyani mafelo meinforum memset moonscale myamaze mydatto mydissent myeffect myfritz mymediapc mypsx myradweb mysecuritycamera myspreadshop mysynology ndjp nhlfan nl0 no-ip now-dns office-on-the oninferno opik ownip pgafan podzone previewship privatizehealthinsurance rackmaze redirectme reserve-online routingthecloud ru schokokeks scrapper-site se seidat selfip sells-it senseering servebbs serveblog serveftp serveminecraft server-on shopselect siteleaf spryt square7 squares static-access subsc-pay supabase sytes thruhere torproject trafficmanager ts tunnelmole twmail uk uni5 usgovcloudapp usgovtrafficmanager vpndns vps-host vusercontent webhop yandexcloud za zabc;network:aem alces appwrite arvo azimuth co tlon;new:builtwithrocket;news:noticeable;nftstorage.link:ipfs;ng:biz col firm gen ltd ngo plc;ngrok.io:ap au eu in jp sa us;ninja:dyn;nl:123website cistron co demon gov hosting-cluster khplay myspreadshop transurl;no:123hjemmeside co myspreadshop;nodeart.io:stage;nospamproxy.com:cloud;now:dyn here tmp;nu:enterprisecloud merseine mine shacknet;nz:cloudns;objectstorage.ch:lpg rma;observableusercontent.com:static;one:kin service website;online:barsy book eero-stage eero heimdns tnas websitebuilder;onstackit.cloud:runs;orange:tech;org:accesscam ae altervista barsy blogdns blogsite bmoattachments boldlygoingnowhere cable-modem camdvr cloudns collegefan couchpotatofries ddnss dnsalias dnsdojo doesntexist dontexist doomdns dpdns dsmynas duckdns dvrdns dynalias dyndns dynserv endofinternet endoftheinternet eu familyds fedorainfracloud fedorapeople freeddns freedesktop from-me fspages game-host gotdns hatenadiary hepforge hk hobby-site homedns homeftp homelinux homeunix hopto httpbin in-dsl in-vpn ip-dynamic iptime is-a-bruinsfan is-a-candidate is-a-celticsfan is-a-chef is-a-geek is-a-knight is-a-linux-user is-a-patsfan is-a-soxfan is-found is-local is-lost is-saved is-very-bad is-very-evil is-very-good is-very-nice is-very-sweet isa-geek jpn js kicks-ass misconfused mlbfan my-firewall myfirewall myftp mysecuritycamera mywire nflfan no-ip now-dns pimienta podzone poivron potager pubtls read-books readmyblog routingthecloud roxa selfip sellsyourhome servebbs serveftp servegame small-web spdns stuff-4-sale sweetpepper toolforge tunk tuxfamily twmail ufcfan us webhop webredirect wmcloud wmflabs wz za zapto;org.uk:affinitylottery glug lug lugs raffleentry weeklylottery;ortsinfo.at:ex kunden;ovh:nerdpol;ovh.net:hosting webpaas;oxa.cloud:tn uk;page:aem blacktops bonto cans codeberg deed deuxfleurs draftbit flypod ginta gitmoap heyflow hlx hostilo linkyhost liveme louped meetsurge mybox mydoo mymagic nanou omgs pdns plesk prod prvcy rocky solidres statichost suddn unrent vibekit;panel.gg:daemon;party.eus:user;ph:cloudns;photos:framer;pictures:1337;pizza:ngrok;pk:1sol;pl:art beep bielsko cfolks co dfirma dkonto ecommerce-shop gda gdansk gdynia gliwice homesklep iqhs krakow krasnik leczna lodz lubartow lublin med myspreadshop pabianice plock poniatowa poznan sdscloud shoparena sieradz simplesite skierniewice sopot swidnik torun unicloud wroc you2 zakopane zgierz;place:co ship;platform.sh:ent eu us;playit.plus:at with;plus:playit;ply.gg:at d6;pm:name own;pr:amp;prgmr.com:xen;primetel.cloud:uk;pro:barsy cloudns keenetic ngrok;prod.fastly.net:a global;project-study.com:dev;pstmn.io:mock;pt:123paginaweb;pub:barsy id kin;pw:cloudns x443;pythonanywhere.com:eu;qcx.io:sys;quickconnect.cn:direct;quickconnect.to:direct;railway.app:up;rb-hosting.io:site;rdpa.co:clusters srvrless;rds.amazonaws.com:af-south-1 ap-east-1 ap-east-2 ap-northeast-1 ap-northeast-2 ap-northeast-3 ap-south-1 ap-south-2 ap-southeast-1 ap-southeast-2 ap-southeast-3 ap-southeast-4 ap-southeast-5 ap-southeast-6 ap-southeast-7 ca-central-1 ca-west-1 eu-central-1 eu-central-2 eu-west-1 eu-west-2 eu-west-3 il-central-1 me-central-1 me-south-1 mx-central-1 sa-east-1 us-east-1 us-east-2 us-gov-east-1 us-gov-west-1 us-northeast-1 us-west-1 us-west-2;re:can netlib var;reclaim.cloud:ca uk us;redo.cloud:apps;reliantlabs.dev:sites;render.com:app;repl.co:id;replit.app:id;replit.dev:teams;repost.aws:private;resinstaging.io:devices;reviews:aem;rip:clan;rit.edu:git-pages;ro:barsy co shop;rocks:lima-city myddns stackit v6 webspace;rs:barsy ox;ru:ac adygeya bashkiria bir cbg com dagestan edu eurodir gov grozny int kalmykia kustanai marine mcdir mcpre mil mordovia msk myjino mytis na4u nalchik net nov org pp pyatigorsk ras spb vladikavkaz vladimir;run:appwrite build canva cloud code database development ferrite frmr liara lovable migration needle onporter ravendb repl rwx sanity sm stackit val vercel wix xver;run.app:mtls;sa-east-1.amazonaws.com:emrappui-prod emrnotebooks-prod emrstudio-prod execute-api s3-accesspoint s3-object-lambda s3-website s3;sa-east-1.on.aws:airflow lambda-url transfer-webapp;sagemaker.aws:experiments;saveincloud.net:jelastic nordeste-idc;scaleforce.net:j;scot:co gov me mygov org;scrypted.io:client;scw.cloud:k8s scalebook smartlabeling;scw.site:ams waw;se:123minsida com iopsys itcouldbewor myspreadshop;services:loginline;sg:enscaled;sh:bearly botda hashbang lovable now sbox surge teleport xport;sh.cn:as;shop:barsy barsyonline base hoplix shopware;show:ms;si:f5 gitpage is-a;site:agental applippli artifen barsy byen caffeine ceero chatgpt cloudera co convex cpanel cyon docsflowy elf fastvps figma-gov figma fusebase greybull heyflow jele jouwweb kliv loginline madethis medusajs nippy notion novecore omniwe onstacks opensocial piebox platformsh playcode preview puter runable scw skyscribe sol sourcecraft square srht support tst wirechunk wpsquared;smithbox.dev:apac aws azure eu;snowflake.app:privatelink;so:surveys zite;space:app-ionos deepdynamic deployagent heiyu hf manus merka myfast project uber vibehost xs4all;spaceapp.dev:on;spawn.cc:instances;speedpartner.de:customer;srcf.net:soc user;srv.us:gh gl;ssl.fastly.net:a b global;st:cn helioho kirara noho;storacha.link:ipfs;storage.dev:t3;storageapi.dev:t3;store:barsy sellfy shopware storebase;strapiapp.com:media;studio:ai sanity;su:abkhazia adygeya aktyubinsk arkhangelsk armenia ashgabad azerbaijan balashov bashkiria bryansk bukhara chimkent dagestan east-kazakhstan exnet georgia grozny ivanovo jambyl kalmykia kaluga karacol karaganda karelia khakassia krasnodar kurgan kustanai lenug mangyshlak mordovia msk murmansk nalchik navoi north-kazakhstan nov obninsk penza pokrovsk sochi spb tashkent termez togliatti troitsk tselinograd tula tuva vladikavkaz vladimir vologda;supabase.co:realtime storage;support:barsy;systems:miren;tawk.email:p;tawkto.email:p;tb-hosting.com:site;team:discourse jelastic;tech:cleverapps layerbase runable;technology:co;teckids.org:s3;tf:sch;th:online shop;tn:orangecloud;to:611 vpnplus x0;today:prequalifyme;tools:myaddr;top:wadl;torproject.net:pages;transip.me:site;trendhosting.cloud:ch de;ts.net:c;tv:better-than dyndns from on-the-web sakura worse-than;tw:mydns url;typeform.com:pro;ua:biz cc co cx inf ltd pp v;uk:barsy conn copro hosp independent-commission independent-inquest independent-inquiry independent-panel independent-review kk5 nimsite oraclegovcloudapps public-inquiry pymnt royal-commission wwxx;unrent.page:tun;us:azure-api azurewebsites c-om cloudns freeddns golffan heliohost is-by land-4-sale ngo noip pointto servername srv stuff-4-sale;us-east-1.amazonaws.com:analytics-gateway emrappui-prod emrnotebooks-prod emrstudio-prod execute-api s3-accesspoint-fips s3-accesspoint s3-deprecated s3-fips s3-object-lambda s3-website s3;us-east-1.on.aws:airflow lambda-url transfer-webapp;us-east-2.amazonaws.com:analytics-gateway emrappui-prod emrnotebooks-prod emrstudio-prod execute-api s3-accesspoint-fips s3-accesspoint s3-deprecated s3-fips s3-object-lambda s3-website s3;us-east-2.on.aws:airflow lambda-url transfer-webapp;us-gov-east-1.amazonaws.com:emrappui-prod emrnotebooks-prod emrstudio-prod execute-api s3-accesspoint-fips s3-accesspoint s3-fips s3-object-lambda s3-website s3;us-gov-east-1.on.aws:transfer-webapp-fips transfer-webapp;us-gov-west-1.amazonaws.com:emrappui-prod emrnotebooks-prod emrstudio-prod execute-api s3-accesspoint-fips s3-accesspoint s3-fips s3-object-lambda s3-website s3;us-gov-west-1.on.aws:transfer-webapp-fips transfer-webapp;us-west-1.amazonaws.com:emrappui-prod emrnotebooks-prod emrstudio-prod execute-api s3-accesspoint-fips s3-accesspoint s3-fips s3-object-lambda s3-website s3;us-west-1.on.aws:airflow lambda-url transfer-webapp;us-west-2.amazonaws.com:analytics-gateway emrappui-prod emrnotebooks-prod emrstudio-prod execute-api s3-accesspoint-fips s3-accesspoint s3-deprecated s3-fips s3-object-lambda s3-website s3;us-west-2.on.aws:airflow lambda-url transfer-webapp;usgovcloudapi.net:servicebus;uy:gv;val.run:web;vc:0e gv mydns;vekrunapp.com:preview;vesence.app:eu us;vip:hidns;w3s.link:ipfs;wa.us:aberdeen bainbridge-isl bellevue bremerton centralia chehalis forks gig-harbor hoquiam keyport kingston olympia port-angeles port-ludlow port-orchard port-townsend poulsbo redmond renton sea seattle sequim shelton silverdale yarrow-point;wafaicloud.com:jed ryd;webaccel.jp:rs user;webhosting.be:site;website:framer;weweb.app:editor-canvas-dev editor-canvas production staging;wf:biz sch;wiardweb.com:pages;wiki:framer;windows.net:servicebus;wmcloud.org:beta;wordsmithmcpcontent.com:staging;work:puter;world:atoms;wpenginepowered.com:js;ws:advisor cloud66 dyndns mypets poehali;wtf:ddns;xmit.co:preview;xn--p1acf:xn--41a xn--80aaa0cvac xn--90a1af xn--90amc xn--c1avg xn--h1ahn xn--h1aliz xn--j1adp xn--j1aef xn--j1ael8b;xverstorage.com:bkk1;xyz:botdash caffeine exe opentunnel telebit;yandexcloud.net:storage website;yt:int org;zone:eureka lima prg1-zerops stackit triton zerops","wildcardTlds":["ck","er","fk","jm","mm","np","pg"],"wildcardBases":["kawasaki.jp","kitakyushu.jp","kobe.jp","nagoya.jp","nom.br","sapporo.jp","sch.uk","sendai.jp","yokohama.jp"],"icannExceptions":["city.kawasaki.jp","city.kitakyushu.jp","city.kobe.jp","city.nagoya.jp","city.sapporo.jp","city.sendai.jp","city.yokohama.jp","www.ck"],"privateWildcardBases":["azurecontainer.io","compute.amazonaws.com","compute.amazonaws.com.cn","digitaloceanspaces.com","elb.amazonaws.com","elb.amazonaws.com.cn","gateway.dev","hosted.app","linodeobjects.com","r.appspot.com","run.app","vultrobjects.com"],"platforms":["000webhostapp.com","akamai.net","akamaihd.net","akamaized.net","amazon.com","amazonaws.com","amplifyapp.com","apple.com","appspot.com","awsapprunner.com","azure-api.net","azureedge.net","azurefd.net","azurestaticapps.net","azurewebsites.net","b-cdn.net","backblazeb2.com","bitbucket.org","blob.core.windows.net","blogspot.com","carrd.co","cdn77.org","cdnjs.cloudflare.com","cloudapp.azure.com","cloudapp.net","cloudflare.com","cloudflare.net","cloudfront.net","cloudfunctions.net","com.be","ddns.net","dfs.core.windows.net","digitaloceanspaces.com","discord.com","discordapp.com","discordapp.net","docs.google.com","drive.google.com","dropbox.com","dropboxusercontent.com","duckdns.org","dynu.net","edgekey.net","edgesuite.net","elasticbeanstalk.com","facebook.com","fastly.net","fastlylb.net","fbcdn.net","file.core.windows.net","firebaseapp.com","fly.dev","framer.app","github.com","github.io","githubusercontent.com","gitlab.com","gitlab.io","glitch.me","googleapis.com","googleusercontent.com","gstatic.com","herokuapp.com","herokudns.com","instagram.com","jsdelivr.net","linodeobjects.com","live.com","loca.lt","mediafire.com","medium.com","mega.nz","microsoft.com","myshopify.com","neocities.org","netlify.app","netlify.com","ngrok-free.app","ngrok.app","ngrok.dev","ngrok.io","no-ip.org","notion.site","notion.so","now.sh","office.com","on.aws","ondigitalocean.app","onedrive.live.com","onrender.com","oraclecloud.com","pages.dev","pastebin.com","queue.core.windows.net","r2.cloudflarestorage.com","r2.dev","railway.app","redd.it","reddit.com","repl.co","replit.dev","run.app","sharepoint.com","sites.google.com","squarespace.com","storage.cloud.google.com","substack.com","surge.sh","t.me","table.core.windows.net","telegram.org","trafficmanager.net","trycloudflare.com","tumblr.com","twitter.com","unpkg.com","vercel.app","web.app","web.core.windows.net","webflow.io","weebly.com","wikipedia.org","windows.net","wixsite.com","wordpress.com","workers.dev","wpcomstaging.com","x.com"]}/*POPUP-PSL-END*/;
  // Prototype-free lookup tables, made at the first same-site check: no Set
  // or iterator the page could replace.
  const table = (list) => {
    const o = objCreate(null);
    for (let i = 0; i < list.length; i++) o[list[i]] = true;
    return o;
  };
  // "parent:label label;..." -> { parent: " label label " }.
  const groups = (text) => {
    const o = objCreate(null);
    const parts = apply(sSplit, text, [";"]);
    for (let i = 0; i < parts.length; i++) {
      const c = apply(sIndexOf, parts[i], [":"]);
      if (c > 0) o[apply(sSlice, parts[i], [0, c])] = " " + apply(sSlice, parts[i], [c + 1]) + " ";
    }
    return o;
  };
  let sets = null;
  const data = () => {
    if (sets) return sets;
    sets = {
      icann: groups(PSL.icann || ""),
      priv: groups(PSL.priv || ""),
      wildcardTlds: table(PSL.wildcardTlds || []),
      wildcardBases: table(PSL.wildcardBases || []),
      icannExceptions: table(PSL.icannExceptions || []),
      privateWildcardBases: table(PSL.privateWildcardBases || []),
      platforms: table(PSL.platforms || []),
    };
    return sets;
  };

  const lower = (s) => apply(sLower, s, []);
  const endsWithDot = (h, d) => h.length > d.length && apply(sSlice, h, [h.length - d.length - 1]) === "." + d;
  const under = (h, d) => h === d || endsWithDot(h, d);
  // "news.example." / "news.example.." (fully qualified form) is the same host as "news.example".
  const noDot = (h) => {
    let end = h.length;
    while (end > 1 && h[end - 1] === ".") end--;
    return end === h.length ? h : apply(sSlice, h, [0, end]);
  };
  // The last `n` labels of a host name.
  function lastLabels(h, n) {
    let i = h.length;
    for (let k = 0; k < n; k++) {
      i = apply(sLastIndexOf, h, [".", i - 1]);
      if (i < 0) return h;
    }
    return apply(sSlice, h, [i + 1]);
  }

  // The part after the first label ("b.c" for "a.b.c"), or "" for one label.
  const parentOf = (h) => {
    const dot = apply(sIndexOf, h, ["."]);
    return dot > 0 ? apply(sSlice, h, [dot + 1]) : "";
  };
  // A name of a "parent:label ..." group: "label.parent".
  const inGroups = (g, h) => {
    const dot = apply(sIndexOf, h, ["."]);
    if (dot <= 0) return false;
    const labels = g[apply(sSlice, h, [dot + 1])];
    return typeof labels === "string" && apply(sIndexOf, labels, [" " + apply(sSlice, h, [0, dot]) + " "]) >= 0;
  };
  // isPublicSuffix() of src/threat/psl.js, on the same data.
  function isSuffix(d, h) {
    const parent = parentOf(h);
    if (!parent) return true; // one label: a top-level domain
    if (inGroups(d.icann, h)) return true;
    // ICANN wildcard rules (*.ck, *.kawasaki.jp) minus their "!" exceptions.
    if (d.icannExceptions[h] !== true) {
      if (parentOf(parent) === "" ? d.wildcardTlds[parent] === true : d.wildcardBases[parent] === true) return true;
    }
    return inGroups(d.priv, h) || d.privateWildcardBases[parent] === true;
  }

  // Registrable domain ("site") of a host: registrableDomain() of
  // src/threat/psl.js. A shared platform parent (github.io) counts as a
  // suffix, so its customers are sites of their own.
  function siteOf(host) {
    const h = noDot(lower(StringFn(host || "")));
    if (!h) return "";
    const d = data();
    let start = 0; // where the label before `rest` begins
    let dot = apply(sIndexOf, h, ["."]);
    if (dot < 0) return h;
    while (dot >= 0) {
      const rest = apply(sSlice, h, [dot + 1]);
      if (isSuffix(d, rest) || d.platforms[rest] === true) return apply(sSlice, h, [start]);
      start = dot + 1;
      dot = apply(sIndexOf, h, [".", dot + 1]);
    }
    return lastLabels(h, 2);
  }

  const hostOfUrl = (s) => {
    try {
      const u = new URLCtor(StringFn(s));
      return urlHostname ? apply(urlHostname, u, []) : u.hostname;
    } catch {
      return "";
    }
  };

  // `base` is the document base URL: window.open resolves against it, and in
  // about:blank / srcdoc / blob: frames it is the creator page, while
  // location.href is opaque (nightly 0.3.5).
  // `origin` is the frame's own origin (window.origin, read at install): an
  // about:blank / srcdoc frame inherits its creator's origin there, while its
  // location.origin is the opaque "null".
  function sameSiteOrAllowed(url, pageLocation, base, origin) {
    const s = StringFn(url == null ? "" : url);
    let u;
    try {
      u = new URLCtor(s, base || pageLocation.href);
    } catch {
      try {
        u = new URLCtor(s, pageLocation.href);
      } catch {
        // Unparsable against every base: only an empty URL (about:blank) is
        // harmless. Anything else goes on to the gesture checks.
        return s === "";
      }
    }
    const protocol = urlProtocol ? apply(urlProtocol, u, []) : u.protocol;
    if (protocol !== "http:" && protocol !== "https:") return (urlHref ? apply(urlHref, u, []) : u.href) === "about:blank";
    const host = noDot(lower(urlHostname ? apply(urlHostname, u, []) : u.hostname));
    // An opaque-URL frame has no hostname: use its inherited origin, then the
    // origin of its URL (real for blob:), then its base URL (sandboxed frames,
    // where both origins are opaque).
    const pageHost = noDot(lower(StringFn(
      pageLocation.hostname || hostOfUrl(origin || "") || hostOfUrl(pageLocation.origin || "") || hostOfUrl(base || "") || "",
    )));
    if (host === pageHost || siteOf(host) === siteOf(pageHost)) return true;
    for (let i = 0; i < ALLOWED_DESTINATIONS.length; i++) if (under(host, ALLOWED_DESTINATIONS[i])) return true;
    return false;
  }

  // The host of an http(s) address, or "" (also for an address with no site).
  function webHost(url, pageLocation, base) {
    try {
      const u = new URLCtor(StringFn(url), base || pageLocation.href);
      const protocol = urlProtocol ? apply(urlProtocol, u, []) : u.protocol;
      if (protocol !== "http:" && protocol !== "https:") return "";
      return noDot(lower(urlHostname ? apply(urlHostname, u, []) : u.hostname));
    } catch {
      return "";
    }
  }

  // The ad network Clickadu: its hosts, or its name in a parameter. The same rule
  // as isAdAddress in src/settings/features.js, with the built-ins captured here.
  const SEARCH_NAMES = "|q|query|search|s|p|wd|word|k|keyword|keywords|term|text|title|u|url|";
  const urlSearch = urlGetter("search");
  function isAdAddress(url, base) {
    try {
      const u = new URLCtor(StringFn(url), base || undefined);
      const protocol = urlProtocol ? apply(urlProtocol, u, []) : u.protocol;
      if (protocol !== "http:" && protocol !== "https:") return false;
      const host = "." + noDot(lower(urlHostname ? apply(urlHostname, u, []) : u.hostname));
      const name = apply(sLastIndexOf, host, [".clickadu."]);
      if (name >= 0 && apply(sIndexOf, apply(sSlice, host, [name + 10]), ["."]) < 0) return true;
      const query = lower(urlSearch ? apply(urlSearch, u, []) : u.search);
      const parts = apply(sSplit, apply(sSlice, query, [1]), ["&"]);
      for (let i = 0; i < parts.length; i++) {
        const at = apply(sIndexOf, parts[i], ["clickadu"]);
        const eq = apply(sIndexOf, parts[i], ["="]);
        if (at < 0) continue;
        if (eq < 0 || at < eq || apply(sIndexOf, SEARCH_NAMES, ["|" + apply(sSlice, parts[i], [0, eq]) + "|"]) < 0) return true;
      }
    } catch {
      // no address
    }
    return false;
  }

  // -> null (allow) or the reason it is blocked.
  function judge(url, ctx) {
    if (sameSiteOrAllowed(url, ctx.location, ctx.base, ctx.origin)) return null;
    if (isAdAddress(url, ctx.base || ctx.location.href)) return "ad network";
    if (!ctx.activation) return "no user gesture";
    if (ctx.opensThisGesture > 0) return "second window in one click";
    if (ctx.lastClickTarget && !ctx.lastClickInteractive) return "popunder (click on page content)";
    return null;
  }

  target.ALLOWED_DESTINATIONS = ALLOWED_DESTINATIONS;
  target.PSL = PSL;
  target.judge = judge;
  target.isAdAddress = isAdAddress;
  target.siteOf = siteOf;
  target.sameSiteOrAllowed = sameSiteOrAllowed;

  // env: { window, document, navigator, location, now(), flagOn(),
  //        signal(leaving, window) (a window was blocked: { url, host, click }),
  //        allowed() (domains whose windows may always open from this site),
  //        ask(host, id), onAnswer(fn(id)) (these two: listed ad hosts),
  //        note() (a script opened a window), judgeEmpty(leaving, click, ago) (the
  //        worker closes the empty window of this click when another site shows
  //        up in it; no answer), oneWindowPerClick }
  target.install = function install(env) {
    const win = env.window;
    const now = env.now || (() => apply(dateNow, undefined, [])); // the page can put a getter on Date
    const flagOn = env.flagOn || (() => false);
    let lastClick = null;
    let opens = 0;
    const getter = (proto, key) => {
      try {
        const d = proto && Object.getOwnPropertyDescriptor(proto, key);
        return d && typeof d.get === "function" ? d.get : null;
      } catch {
        return null;
      }
    };
    const protoOf = (C) => (C && C.prototype) || null;
    const closestFn = protoOf(win.Element) && typeof win.Element.prototype.closest === "function" ? win.Element.prototype.closest : null;
    const composedPathFn = protoOf(win.Event) && typeof win.Event.prototype.composedPath === "function" ? win.Event.prototype.composedPath : null;
    const targetGet = getter(protoOf(win.Event), "target");
    const parentElementGet = getter(protoOf(win.Node), "parentElement");
    const isActiveGet = getter(protoOf(win.UserActivation), "isActive");
    const baseURIGet = getter(protoOf(win.Node), "baseURI");
    const baseOf = () => {
      try {
        const b = baseURIGet ? apply(baseURIGet, env.document, []) : env.document.baseURI;
        return typeof b === "string" ? b : "";
      } catch {
        return "";
      }
    };
    // Read now, before page scripts run: window.origin is replaceable.
    let ownOrigin = "";
    try {
      const o = win.origin;
      ownOrigin = typeof o === "string" ? o : "";
    } catch {
      // stays ""
    }
    const ua = env.navigator && env.navigator.userActivation;
    // The real clicked node: the first entry of composedPath() (inside open or
    // closed shadow roots), else event.target.
    const clickedNode = (e) => {
      try {
        if (composedPathFn) {
          const path = apply(composedPathFn, e, []);
          if (path && path.length) return path[0];
        }
      } catch {
        // fall through
      }
      return targetGet ? apply(targetGet, e, []) : e.target;
    };
    const interactive = (node, what = INTERACTIVE) => {
      try {
        if (!node) return false;
        let n = node;
        if (closestFn) {
          // A text node has no closest(): start from its parent element.
          try {
            return !!apply(closestFn, n, [what]);
          } catch {
            n = parentElementGet ? apply(parentElementGet, n, []) : n.parentElement;
            return n ? !!apply(closestFn, n, [what]) : false;
          }
        }
        if (typeof n.closest === "function") return !!n.closest(what);
      } catch {
        // fail open below
      }
      return true;
    };
    // ---- links, forms and the page itself ----
    const method = (C, key) => (protoOf(C) && typeof C.prototype[key] === "function" ? C.prototype[key] : null);
    const attributeFn = method(win.Element, "getAttribute");
    const boxFn = method(win.Element, "getBoundingClientRect");
    const preventFn = method(win.Event, "preventDefault");
    const preventedGet = getter(protoOf(win.Event), "defaultPrevented");
    const styleFn = typeof win.getComputedStyle === "function" ? win.getComputedStyle : null;
    const styleGet = getter(protoOf(win.HTMLElement), "style");
    const setAttributeFn = method(win.Element, "setAttribute");
    const removeAttributeFn = method(win.Element, "removeAttribute");
    const mouseGet = (key) => getter(protoOf(win.MouseEvent), key);
    const buttonGet = mouseGet("button");
    const ctrlGet = mouseGet("ctrlKey");
    const metaGet = mouseGet("metaKey");
    const shiftGet = mouseGet("shiftKey");
    const keyGet = getter(protoOf(win.KeyboardEvent), "key");
    const setPropertyFn = method(win.CSSStyleDeclaration, "setProperty");
    const textGet = getter(protoOf(win.Node), "textContent");
    const childCountGet = getter(protoOf(win.Element), "childElementCount");
    const queryFn = method(win.Document, "querySelector");
    const later = typeof win.setTimeout === "function" ? win.setTimeout : setTimeout;
    const phaseGet = getter(protoOf(win.Event), "eventPhase");
    const submitterGet = getter(protoOf(win.SubmitEvent), "submitter");
    const navigateGet = (key) => getter(protoOf(win.NavigateEvent), key);
    const userInitiatedGet = navigateGet("userInitiated");
    const destinationGet = navigateGet("destination");
    const destinationUrlGet = getter(protoOf(win.NavigationDestination), "url");
    const sameDocumentGet = getter(protoOf(win.NavigationDestination), "sameDocument");
    const cancelableGet = getter(protoOf(win.Event), "cancelable");
    const read = (get, o, key) => (get ? apply(get, o, []) : o[key]);
    let clicking = null; // the element whose click() runs now: judged already
    let heard = false; // and the window saw its event
    // Events of this gesture that open a window when the page lets them: they
    // count once their handlers are done and none of them stopped the event.
    let maybe = [];
    const opened = () => {
      let n = opens;
      for (let i = 0; i < maybe.length; i++) if (read(phaseGet, maybe[i], "eventPhase") === 0 && !prevented(maybe[i])) n += 1;
      return n;
    };
    const newGesture = () => {
      opens = 0;
      maybe = [];
    };
    // Links, forms and the page itself: the click was on plain page content. A
    // thing with a hand cursor is a card or a menu item, a covering link is not.
    const plainClick = (click) => {
      if (!click || !click.target) return false;
      if (click.layer) return true;
      if (click.interactive || interactive(click.target, MENU)) return false;
      const look = styleFn ? apply(styleFn, win, [click.target]) : null;
      return !look || look.cursor !== "pointer";
    };
    const putAttribute = (el, key, value) => {
      if (value === null) {
        if (removeAttributeFn) apply(removeAttributeFn, el, [key]);
        else el.removeAttribute(key);
      } else if (setAttributeFn) apply(setAttributeFn, el, [key, value]);
      else el.setAttribute(key, value);
    };
    const attribute = (el, key) => (attributeFn ? apply(attributeFn, el, [key]) : el.getAttribute(key));
    const prevent = (e) => (preventFn ? apply(preventFn, e, []) : e.preventDefault());
    const prevented = (e) => (preventedGet ? apply(preventedGet, e, []) : e.defaultPrevented) === true;
    // The dot goes with the page. When the clicked link opens the next page of
    // this site in this tab, the worker puts the dot on that page (`leaving`).
    const isLeaving = (click = lastClick) => {
      const link = click && click.link;
      return !!link && !link.opens && !link.ownTab && siteOf(link.host) === siteOf(webHost(baseOf() || env.location.href, env.location, ""));
    };
    // `url`: the window's address, for the card in the popup.
    const blocked = (url) => {
      if (!env.signal) return;
      const w = { __proto__: null, url: "", host: "", click: !!freshClick() };
      try {
        w.host = url ? webHost(url, env.location, baseOf()) : "";
        if (w.host) {
          const u = new URLCtor(StringFn(url), baseOf() || env.location.href);
          w.url = urlHref ? apply(urlHref, u, []) : u.href;
          if (w.url.length > 4096) w.url = "";
        }
      } catch {
        // the card says that the address is not known
      }
      env.signal(isLeaving(), w);
    };
    // A script opens a window to another site, or an empty one, and the guard
    // cannot follow it: the worker hears that it happened (openedAd).
    const note = (url) => {
      if (env.note && (!url || elsewhere(url))) env.note();
    };
    const freshClick = () => (lastClick && now() - lastClick.at < 5000 ? lastClick : null);
    // The frame of this page that has the focus, or null.
    const activeGet = getter(protoOf(win.Document), "activeElement");
    const localNameGet = getter(protoOf(win.Element), "localName");
    const nameOf = (el) => {
      try {
        return StringFn((localNameGet ? apply(localNameGet, el, []) : el && el.localName) || "");
      } catch {
        return "";
      }
    };
    const focusedFrame = () => {
      const el = activeGet ? apply(activeGet, env.document, []) : env.document.activeElement;
      const name = el ? nameOf(el) : "";
      return name === "iframe" || name === "frame" ? el : null;
    };
    // The click for the rule "one click, one destination". This page does not hear a
    // click in a frame of it, but the focus goes there: then a window (the bank's
    // page after "Pay" in a frame) belongs to that click, not to the link before. A
    // page can put the focus there itself, so not within half a second of the click.
    const linkClick = () => {
      const click = freshClick();
      const frame = click && focusedFrame();
      return frame && frame !== click.frame && now() - click.at >= 500 ? null : click;
    };
    // Enter on a link, and the page stopped the key: no click comes, the page acts by itself.
    const ownKey = (click) => !!click.key && !click.link && prevented(click.key);
    // An empty frame that the page made: a click in the page lets it open windows.
    let helperFrame = false;
    try {
      helperFrame = win.top !== win && webHost(env.location.href, env.location, "") === "";
    } catch {
      // stays an ordinary frame
    }
    // The rules of window.open for any address.
    // `made`: a link or form, not window.open. `empty`: a window without an address.
    // Of a click in a frame the page only knows the focus (linkClick), which a page can
    // move itself. That is good enough for a window that shows nothing yet ("Pay" in a
    // frame, and the page opens the bank's window), not for an address.
    const verdict = (url, made, empty) => {
      if (allowedHere(url)) return null;
      const activation = ua ? (isActiveGet ? apply(isActiveGet, ua, []) : ua.isActive) === true : true;
      // Transient user activation lasts about 5 s in Chrome: a gesture
      // stays the judged one for that long (a delayed popunder).
      const fresh = empty ? linkClick() : freshClick();
      if (helperFrame && !fresh && elsewhere(url)) return "a frame that nobody clicked";
      return judge(url, {
        location: env.location, base: baseOf(), origin: ownOrigin, activation, opensThisGesture: fresh ? opened() : 0,
        lastClickTarget: fresh ? fresh.target : null, lastClickInteractive: fresh ? (made ? !plainClick(fresh) : fresh.interactive || (!!empty && !fresh.layer && interactive(fresh.target, MENU))) : true,
      });
    };
    // The visitor chose "Always allow" for this domain on this site.
    const allowedHere = (url) => {
      const list = env.allowed ? env.allowed() : null;
      if (!list || !list.length) return false;
      const host = webHost(url, env.location, baseOf());
      const site = host && siteOf(host);
      for (let i = 0; i < list.length; i++) if (site && (list[i] === site || list[i] === host)) return true;
      return false;
    };
    const elsewhere = (url) => !sameSiteOrAllowed(url, env.location, baseOf(), ownOrigin) && !allowedHere(url);
    const targetOf = (el) => {
      let name = attribute(el, "target");
      if (name === null) {
        const doc = env.document;
        const b = queryFn ? apply(queryFn, doc, ["base[target]"]) : doc.querySelector("base[target]");
        name = b ? attribute(b, "target") : "";
      }
      return StringFn(name || "");
    };
    const newWindow = (el) => lower(targetOf(el)) === "_blank";
    // The address of the link around `node`, when a click on it opens a web
    // page in a new window (`any`: or in this one); else null.
    const blankLink = (node, any) => {
      let el = null;
      try {
        el = closestFn ? apply(closestFn, node, ["a[href],area[href]"]) : node.closest("a[href],area[href]");
      } catch {
        const up = parentElementGet ? apply(parentElementGet, node, []) : node.parentElement;
        el = up ? (closestFn ? apply(closestFn, up, ["a[href],area[href]"]) : up.closest("a[href],area[href]")) : null;
      }
      if (!el || attribute(el, "download") !== null) return null;
      const opens = newWindow(el);
      if (!opens && !any) return null;
      const url = StringFn(attribute(el, "href"));
      const host = webHost(url, env.location, baseOf());
      return host ? { __proto__: null, el, url, host, opens, target: attribute(el, "target"), into: targetOf(el) } : null;
    };
    // As the browser reads it: it drops spaces and line ends around an address. With
    // a # or a ? behind it the page is just as empty.
    const isBlank = (address) => {
      try {
        const u = new URLCtor(address);
        const bare = lower(urlHref ? apply(urlHref, u, []) : u.href);
        return bare === "about:blank" || apply(sIndexOf, bare, ["about:blank#"]) === 0 || apply(sIndexOf, bare, ["about:blank?"]) === 0;
      } catch {
        return false; // an address of this site
      }
    };
    // Two addresses of one page, whatever comes after the #.
    const samePage = (url, other) => {
      const bare = (to) => {
        const u = new URLCtor(to, baseOf() || env.location.href);
        const text = urlHref ? apply(urlHref, u, []) : u.href;
        const at = apply(sIndexOf, text, ["#"]);
        return at < 0 ? text : apply(sSlice, text, [0, at]);
      };
      try {
        return bare(url) === bare(other === undefined ? env.location.href : other);
      } catch {
        return false;
      }
    };
    // ---- one click, one destination ----
    // The visitor's click on a link opens that link. A window to another site
    // that a script opens from the same click is a second destination: not
    // opened, or closed. A page that stops its link and opens a window in its
    // place keeps the window. A page that stops its link and goes there by
    // script (one-page sites) opened the link.
    //   click.press  the link under the finger, as it was at the first event
    //   click.link   the link of the click
    //   click.held   a window that waits until the page's handlers are done
    //   click.own    a script opened the link's own address in a new window
    const webLink = (node) => {
      const link = blankLink(node, true);
      return link && !samePage(link.url) ? link : null; // href="#": the page acts by itself
    };
    const stopped = (link) => prevented(link.event) && !link.went;
    const followed = (link) => !stopped(link) && (link.went || read(phaseGet, link.event, "eventPhase") === 0);
    // null, or when a window to `url` comes: "before" the click is done, while
    // its handlers run ("during"), or "after" the link opened. "wait": the page
    // stopped its link, and may still go there by script. A window can be closed
    // then; a link or a form of a script cannot, so it waits.
    const second = (url) => {
      const fresh = linkClick();
      const link = fresh && (fresh.link || (fresh.down && !ownKey(fresh) && fresh.press));
      if (!link || !elsewhere(url)) return null;
      const host = webHost(url, env.location, baseOf());
      if (!host || siteOf(host) === siteOf(link.host)) return null;
      if (!fresh.link) return "before";
      if (stopped(link)) return link.opens ? null : "wait";
      return followed(link) ? "after" : "during";
    };
    const hold = (url, run) => {
      const click = lastClick;
      if (click.held && !click.held.done) return blocked(url);
      const held = { __proto__: null, run, url, done: false, ran: 0 };
      click.held = held;
      if (click.link && read(phaseGet, click.link.event, "eventPhase") === 0) return apply(later, win, [() => letGo(click), 250]);
      if (click.key) {
        apply(later, win, [() => {
          if (held.done || !ownKey(click)) return;
          held.done = true;
          run();
        }, 0]);
      }
      // The finger went up beside the link: no click comes.
      apply(later, win, [() => {
        if (!held.done) blocked(url);
      }, 1200]);
    };
    const letGo = (click) => {
      const held = click.held;
      if (!held || held.done) return;
      held.done = true;
      // The page stopped its link: this window is the link's stand-in.
      if (stopped(click.link)) {
        held.ran = now();
        held.run();
      }
      else blocked(held.url);
    };
    // A second window of the click.
    const closeBeside = (click, w) => {
      const link = click.link;
      w.closed = true;
      // Chrome opens one window for each click. The page used it for the
      // ad, so the link's own window did not come: the ad's window shows
      // the link instead.
      if (link && env.oneWindowPerClick && !link.shown) w.show(link.url);
      else w.close();
      if (link) link.shown = true;
      blocked(w.url);
    };
    // Each event of a click has an object of its own (track); the last one knows
    // the link. They share the list of windows.
    const settle = (click) => {
      click.windows.click = click;
      apply(later, win, [() => {
        try {
          if (stopped(click.link)) {
            // Its stand-in opens after all. A one-page site goes to the link in a moment.
            if (!click.link.opens) apply(later, win, [() => letGo(click), 250]);
            else letGo(click);
            return;
          }
          letGo(click);
          for (let i = 0; i < click.windows.list.length; i++) {
            const w = click.windows.list[i];
            if (w.closed || (w.host && siteOf(w.host) === siteOf(click.link.host))) continue;
            // The page's handler can have given the link its target after the window.
            if (w.name && !click.link.here && !click.link.ownTab && targetOf(click.link.el) === w.name) continue;
            if (w.filled && w.filled()) {
              // Text alone is a receipt, or "Loading..." before an ad.
              if (w.late || w.waits || !w.marked()) judgeOnce(w);
              continue;
            }
            // The link needs this window (closeBeside), and only an empty one can show it.
            if (!w.waits || (env.oneWindowPerClick && !click.link.shown)) closeBeside(click, w);
            else if (!w.timer) {
              // The worker knows which domains are always allowed. Nothing showed up
              // in 10 seconds: it is no such window.
              w.timer = true;
              judgeOnce(w);
              apply(later, win, [() => {
                try {
                  if (!w.closed && !w.gone() && w.empty() && !w.filled()) closeBeside(click, w);
                } catch {
                  // the window stays
                }
              }, 10000]);
            }
          }
        } catch {
          // the window stays
        }
      }, 0]);
    };
    // A script gave the pressed link another site and a new window, while the
    // finger was on it: the link gets its own address back.
    const swapBack = (was, link) => {
      if (!was || !link || was.el !== link.el || was.opens || !link.opens || elsewhere(was.url) || !elsewhere(link.url)) return link;
      putAttribute(was.el, "href", was.url);
      putAttribute(was.el, "target", was.target);
      blocked(link.url);
      return was;
    };
    // A link that covers the page and shows nothing. Only one that is pinned to
    // the window: an empty link over a picture or a card belongs to the page.
    const invisibleLayer = (el) => {
      if (!styleFn) return false;
      const look = apply(styleFn, win, [el]);
      if (!look || look.position !== "fixed") return false;
      const box = boxFn ? apply(boxFn, el, []) : el.getBoundingClientRect();
      if (box.width * box.height < 0.6 * win.innerWidth * win.innerHeight) return false;
      if (+look.opacity < 0.05) return true;
      const text = textGet ? apply(textGet, el, []) : el.textContent;
      const children = childCountGet ? apply(childCountGet, el, []) : el.childElementCount;
      const colour = StringFn(look.backgroundColor);
      return children === 0 && apply(sTrim, StringFn(text || ""), []) === "" && look.backgroundImage === "none" && (colour === "transparent" || colour === "rgba(0, 0, 0, 0)");
    };
    function clickedLink(e, node, ownTab) {
      const link = swapBack(lastClick.press, blankLink(node, true));
      if (!link) return;
      if (link.opens && elsewhere(link.url) && invisibleLayer(link.el)) {
        prevent(e);
        blocked(link.url);
        // Its own handlers still run: no window for them.
        lastClick.interactive = false;
        lastClick.layer = true;
        lastClick.press = null;
        const style = styleGet ? apply(styleGet, link.el, []) : link.el.style;
        if (setPropertyFn) apply(setPropertyFn, style, ["pointer-events", "none", "important"]);
        else style.setProperty("pointer-events", "none", "important");
        return;
      }
      if (samePage(link.url)) return; // href="#": the page opens a window itself
      // shown: the link needs no window of a script to show in. The browser's own
      // new tab (Ctrl, middle click) counts as the one window of the click too.
      lastClick.link = { __proto__: null, event: e, el: link.el, host: link.host, url: link.url, opens: link.opens, target: link.target, into: link.into, shown: !link.opens && !ownTab, went: false, here: false, ownTab };
      settle(lastClick);
    }
    const beside = "second window in one click";
    // Why the page may not open this link by itself, or null.
    const linkReason = (link) => verdict(link.url, true) || (second(link.url) ? beside : null);
    // Stopped beside the visitor's own link: when the page stops that link
    // afterwards, this one was its stand-in and opens after all.
    const stopLink = (link, reason) => {
      const when = second(link.url);
      if (reason !== beside || !nativeClick || when === null || when === "after") return blocked(link.url);
      hold(link.url, () => {
        clicking = link.el; // judged already
        try {
          apply(nativeClick, link.el, []);
        } finally {
          clicking = null;
        }
      });
    };
    // A click event that a script sent to a link of the page, before the page's
    // handlers; `after` them the address can be another one.
    function scriptClick(e, after) {
      const node = clickedNode(e);
      const own = clicking !== null && node === clicking;
      if (own && !after) heard = true;
      const link = blankLink(node);
      if (!link || prevented(e)) return;
      if (after && link.host === judged.host && e === judged.event) return;
      const reason = own && !after ? null : linkReason(link);
      if (reason) {
        prevent(e);
        stopLink(link, reason);
        return;
      }
      if (after) return;
      if (!own) note(link.url);
      judged = { __proto__: null, event: e, host: link.host };
      if (freshClick()) add(maybe, e);
    }
    let judged = { event: null, host: "" };
    const onClickAfter = (e) => {
      try {
        if (!e || !flagOn()) return;
        if (e.isTrusted !== true) scriptClick(e, true);
        else if (lastClick && lastClick.link && lastClick.link.event === e) swapBack(lastClick.link, blankLink(clickedNode(e), true));
      } catch {
        // fail open
      }
    };
    const wrap = (proto, key, handler) => {
      try {
        const native = proto && proto[key];
        if (typeof native !== "function") return;
        proto[key] = new Proxy(native, { __proto__: null, apply: handler }); // no "get" of the page in it
      } catch {
        // stays native
      }
    };
    const nativeClick = method(win.HTMLElement, "click");
    wrap(protoOf(win.HTMLElement), "click", (fn, self, args) => {
      let link = null;
      const before = opens;
      const outer = clicking;
      try {
        link = flagOn() ? blankLink(self) : null;
        const reason = link && linkReason(link);
        if (reason) {
          stopLink(link, reason);
          return undefined;
        }
      } catch {
        link = null; // fail open
      }
      clicking = self;
      heard = false;
      try {
        return apply(fn, self, args);
      } finally {
        // A link outside the page: the window saw no event. A handler that
        // opened the window itself counted it.
        if (link && !heard && opens === before && freshClick()) opens += 1;
        if (link) note(link.url);
        clicking = outer;
        heard = true;
      }
    });
    // A form may have a field with the name "action" or "target": the
    // attributes are read, not the properties.
    // The address of a form that opens a new window, or "".
    const blankForm = (form, button) => {
      const target = button ? attribute(button, "formtarget") : null;
      if (target !== null ? lower(StringFn(target)) !== "_blank" : !newWindow(form)) return "";
      const own = button ? attribute(button, "formaction") : null;
      const url = StringFn((own !== null ? own : attribute(form, "action")) || env.location.href);
      return webHost(url, env.location, baseOf()) ? url : "";
    };
    // true: the form may go. Beside the visitor's own link it waits, or stays.
    const stopForm = (url, run) => {
      const when = second(url);
      if (when === null) return true;
      if (when === "after") blocked(url);
      else hold(url, run);
      return false;
    };
    // A form that waits is sent as it was: a page can take it away, or give it another
    // address, right after submit(). The browser sends no form that is not in the page.
    const connectedGet = getter(protoOf(win.Node), "isConnected");
    const appendFn = method(win.Node, "appendChild");
    const removeFn = method(win.Element, "remove");
    const insertFn = method(win.Node, "insertBefore");
    const parentGet = getter(protoOf(win.Node), "parentNode");
    const nextGet = getter(protoOf(win.Node), "nextSibling");
    // The button that sends it can say where it goes, and how.
    const formLater = (form, send, button) => {
      const PLACE = ["action", "target", "method", "enctype"];
      const was = [];
      for (let i = 0; i < 4; i++) {
        const own = button ? attribute(button, "form" + PLACE[i]) : null;
        add(was, own !== null ? own : attribute(form, PLACE[i]));
      }
      return () => {
        const is = [];
        for (let i = 0; i < 4; i++) add(is, attribute(form, PLACE[i]));
        const away = (connectedGet ? apply(connectedGet, form, []) : form.isConnected) === false;
        const box = away ? read(parentGet, form, "parentNode") : null;
        const next = box ? read(nextGet, form, "nextSibling") : null;
        try {
          for (let i = 0; i < 4; i++) putAttribute(form, PLACE[i], was[i]);
          if (away) {
            const root = env.document.documentElement;
            if (appendFn) apply(appendFn, root, [form]);
            else root.appendChild(form);
          }
          send();
        } catch {
          // not sent
        } finally {
          for (let i = 0; i < 4; i++) putAttribute(form, PLACE[i], is[i]);
          try {
            if (box) {
              if (insertFn) apply(insertFn, box, [form, next]);
              else box.insertBefore(form, next);
            } else if (away) {
              if (removeFn) apply(removeFn, form, []);
              else form.remove();
            }
          } catch {
            // the page changed that place meanwhile
          }
        }
      };
    };
    const nativeSubmit = method(win.HTMLFormElement, "submit");
    wrap(protoOf(win.HTMLFormElement), "submit", (fn, self, args) => {
      try {
        const url = flagOn() ? blankForm(self, null) : "";
        if (url && verdict(url, true)) {
          blocked(url);
          return undefined;
        }
        if (url && !stopForm(url, formLater(self, () => apply(fn, self, args)))) return undefined;
        if (url && freshClick()) opens += 1;
        if (url) note(url);
      } catch {
        // fail open
      }
      return apply(fn, self, args);
    });
    // submit() sends no event; requestSubmit() and a clicked button do.
    const onSubmit = (e) => {
      try {
        const form = read(targetGet, e, "target");
        const button = read(submitterGet, e, "submitter") || null;
        const url = flagOn() ? blankForm(form, button) : "";
        if (!url) return;
        if (verdict(url, true)) {
          prevent(e);
          blocked(url);
        } else if (!stopForm(url, formLater(form, () => apply(nativeSubmit, form, []), button))) {
          prevent(e);
        } else if (freshClick()) {
          if (e.isTrusted !== true) note(url);
          add(maybe, e);
        }
      } catch {
        // fail open
      }
    };
    // Clicks on a link that the page stopped, from before the newest click or key: on a
    // slow page the visitor clicks again before the page goes to the link.
    let earlier = [];
    const keepClick = () => {
      const old = lastClick;
      if (!old || !old.link || !stopped(old.link)) return;
      const list = [old];
      for (let i = 0; i < earlier.length && i < 4; i++) add(list, earlier[i]);
      earlier = list;
    };
    // The page stopped its link and goes there now: no window of that click is the link's.
    const arrived = (click) => {
      click.link.here = true;
      click.link.went = true;
      settle(click);
      const held = click.held;
      if (!held || !held.ran) return;
      // Its stand-in opened after the wait (letGo) and gave no handle: the worker closes it.
      const ago = now() - held.ran;
      held.ran = 0;
      if (env.takeBack) env.takeBack(isLeaving(click), ago);
    };
    // The page goes to another site by itself, behind the window that the same
    // click opened. Only after a click on plain page content: a coupon button
    // opens the code in a new window and goes to the shop.
    const onNavigate = (e) => {
      try {
        if (!flagOn()) return;
        const fresh = freshClick();
        const to = read(destinationGet, e, "destination");
        const url = StringFn(read(destinationUrlGet, to, "url"));
        let came = false;
        for (let i = 0; i < earlier.length; i++) {
          const old = earlier[i];
          if (now() - old.at >= 5000 || !stopped(old.link) || !samePage(url, old.link.url)) continue;
          arrived(old);
          came = true;
        }
        if (!fresh) return;
        const link = fresh.link;
        // This tab goes to the link: no other window is the link's.
        // history.pushState() beside a link that is not stopped only writes the address.
        if (link && stopped(link) && samePage(url, link.url)) return arrived(fresh);
        if (came) return;
        if (link && !link.here && samePage(url, link.url) && read(sameDocumentGet, to, "sameDocument") !== true) {
          link.here = true;
          settle(fresh);
        }
        // The link's page went to a new window by script, and this one goes to
        // the ad. A link with a new window of its own is often a coupon.
        const under = link && !link.opens && fresh.own && siteOf(webHost(url, env.location, baseOf())) !== siteOf(link.host);
        if (!under && (opened() === 0 || !plainClick(fresh))) return;
        if (read(userInitiatedGet, e, "userInitiated") || !read(cancelableGet, e, "cancelable")) return;
        if (!webHost(url, env.location, baseOf()) || !elsewhere(url)) return;
        prevent(e);
        blocked(url);
      } catch {
        // fail open
      }
    };
    // Windows to other sites, until the worker says that the lists block the
    // pages of that host.
    let asked = [];
    let windowIds = 0;
    if (env.onAnswer) {
      env.onAnswer((id) => {
        try {
          for (let i = 0; i < asked.length; i++) {
            const w = asked[i];
            if (w.closed || w.id !== id || !flagOn()) continue;
            w.closed = true;
            w.close();
            blocked(w.url);
          }
        } catch {
          // the window stays
        }
      });
    }
    // A window that opens empty and gets its address later (about:blank first)
    // goes past the rules, for an empty window has no site. When a window to
    // another site would have been stopped here, the worker looks which page shows
    // up in it, and has it closed when that is another site.
    const judgeEmpty = (opened) => {
      if (env.judgeEmpty) env.judgeEmpty(isLeaving(), !!freshClick(), opened === undefined ? 0 : now() - opened);
    };
    // window.open("", name) gives back a window that is there already, or a frame of
    // the page. The guard judged that one when it opened, or had no reason to.
    const known = new WeakSetCtor();
    const isFrame = (handle) => {
      try {
        return !!handle.top && handle.top !== handle;
      } catch {
        return false; // a window
      }
    };
    const isNew = (handle) => {
      const seen = apply(wsHas, known, [handle]);
      if (!seen) apply(wsAdd, known, [handle]);
      return !seen && !isFrame(handle);
    };
    const judgeOnce = (w) => {
      if (w.judged) return;
      w.judged = true;
      judgeEmpty(w.opened);
    };
    // The page can put its own close() and closed on a window that is still empty.
    const nativeClose = typeof win.close === "function" ? win.close : null;
    const closedGet = getter(win, "closed");
    const closeWindow = (handle) => {
      try {
        if (nativeClose) return void apply(nativeClose, handle, []);
      } catch {
        // not a window of this browser's kind: its own close()
      }
      handle.close();
    };
    const isClosed = (handle) => {
      try {
        if (closedGet) return apply(closedGet, handle, []);
      } catch {
        // as above
      }
      return handle.closed;
    };
    const stillEmpty = (handle) => {
      try {
        return !!handle.document;
      } catch {
        return false; // a page of another origin
      }
    };
    // An empty window that a script opened from a click on a link.
    const emptyBeside = (handle, name) => {
      const fresh = linkClick();
      const link = fresh && (fresh.link || fresh.press);
      if (!handle || !link || ownKey(fresh)) return;
      // <a target="pay" onclick="window.open('', 'pay', 'width=500')">: the link opens in it,
      // unless the link goes to this tab after all (settle).
      // "_blank" and the like are no names: they never mean the same window twice.
      const key = "|" + lower(name || "") + "|";
      const own = apply(sIndexOf, "||_blank|_self|_parent|_top|", [key]) < 0 ? name : "";
      // The link's window was open before this click and shows its page: a chat, a player.
      if (own && link.into === own && !stillEmpty(handle)) return;
      const w = {
        __proto__: null, host: "", url: "", name: own, waits: false, late: false, opened: now(), timer: false, judged: false, closed: false, gone: () => isClosed(handle), close: () => closeWindow(handle), show: (to) => showLink(handle, to), empty: () => stillEmpty(handle),
        // The page wrote something into it: a receipt, a print view.
        filled: () => {
          if (!stillEmpty(handle)) return false;
          const body = handle.document.body;
          if (!body) return false;
          const text = textGet ? apply(textGet, body, []) : body.textContent;
          return body.childElementCount > 0 || apply(sTrim, StringFn(text || ""), []) !== "";
        },
        // With elements in it.
        marked: () => {
          const body = stillEmpty(handle) ? handle.document.body : null;
          return !!body && body.childElementCount > 0;
        },
      };
      add(fresh.windows.list, w);
      // It can become a window that the visitor always allows: the page that shows
      // up in it decides.
      w.waits = !!env.allowed && env.allowed().length > 0;
      if (fresh.link) {
        w.late = followed(fresh.link);
        settle(fresh);
        return;
      }
      // The finger is still down. When no click comes, or none on the link, nothing
      // else looks at this window (a stopped link keeps it, see settle).
      apply(later, win, [() => {
        // (a slow press on a link into this window: its click still comes)
        if (!fresh.windows.click && !ownKey(fresh) && !(own && targetOf(link.el) === own)) judgeOnce(w);
      }, 1200]);
    };
    const showLink = (handle, to) => {
      const next = new URLCtor(to, baseOf() || env.location.href);
      // As a link does: the new page gets no way back to this one.
      try {
        handle.opener = null;
      } catch {
        closeWindow(handle);
        return;
      }
      handle.location.replace(urlHref ? apply(urlHref, next, []) : next.href);
    };
    const openedWindow = (url, handle) => {
      if (!handle || url == null || !elsewhere(url)) return;
      const host = webHost(url, env.location, baseOf());
      if (!host) return;
      const w = {
        __proto__: null, id: ++windowIds, host, url, name: "", waits: false, closed: false, close: () => closeWindow(handle),
        show: (to) => showLink(handle, to),
      };
      const fresh = linkClick();
      if (fresh) {
        add(fresh.windows.list, w);
        if (fresh.link) settle(fresh);
      }
      if (!env.ask) return;
      asked = asked.length < 5 ? asked : [];
      add(asked, w);
      env.ask(host, w.id);
    };
    // A gesture is recorded from its first event: pointerdown and mousedown
    // start user activation before the click exists, and a popunder can open
    // right there (nightly 0.3.5). The click of the same gesture only updates
    // the target; it does not reset the window count of that gesture.
    const track = (type) => (e) => {
      try {
        if (e && e.isTrusted !== true && type === "click" && flagOn()) return scriptClick(e);
        if (!e || e.isTrusted !== true) return;
        if (type === "auxclick" && read(buttonGet, e, "button") !== 1) return;
        const t = clickedNode(e);
        const at = now();
        const clicked = type === "click" || type === "auxclick";
        const sameGesture = lastClick && lastClick.down && type !== "pointerdown" && at - lastClick.at < (lastClick.press ? 5000 : 1000);
        const was = sameGesture ? lastClick : null;
        keepClick();
        lastClick = {
          __proto__: null, link: null, key: null, layer: false, frame: focusedFrame(),
          at: was ? was.at : at, target: t, interactive: interactive(t), down: !clicked, windows: was ? was.windows : { __proto__: null, list: [], click: null },
          press: was ? was.press : null, held: was ? was.held : null, own: was ? was.own : false,
        };
        if (!sameGesture) newGesture();
        if (!flagOn()) return;
        if (!clicked) lastClick.press = lastClick.press || webLink(t);
        else clickedLink(e, t, type === "auxclick" || !!(read(ctrlGet, e, "ctrlKey") || read(metaGet, e, "metaKey") || read(shiftGet, e, "shiftKey")));
      } catch {
        // fail open
      }
    };
    // On window in capture phase, registered at document_start: it runs before
    // any page listener, so a page window-capture listener that stops
    // propagation cannot hide the gesture (as the clipboard guard does).
    const listenOn = typeof win.addEventListener === "function" ? win : env.document;
    try {
      listenOn.addEventListener("click", onClickAfter, false);
    } catch {
      // made links are judged once only
    }
    for (const type of ["pointerdown", "mousedown", "click", "auxclick"]) {
      try {
        listenOn.addEventListener(type, track(type), true);
      } catch {
        // no tracking for this event: only the other checks apply
      }
    }
    // A trusted key press starts a gesture of its own (review 2026-11-16).
    // Before, a click into a search box and Enter within 5 s (the site opens
    // results from its keydown handler) was judged by the old click on the
    // text field, a "popunder". The focused element is the target: a control
    // counts as interactive; the page body or root (nothing focused) counts as
    // page content, like a click on plain text.
    try {
      listenOn.addEventListener("keydown", (e) => {
        try {
          if (!e || e.isTrusted !== true) return;
          const t = clickedNode(e);
          const name = nameOf(t);
          // Enter on a link: the browser's click comes next.
          const press = flagOn() && read(keyGet, e, "key") === "Enter" ? webLink(t) : null;
          keepClick();
          lastClick = {
            __proto__: null, link: null, key: press ? e : null, layer: false, frame: focusedFrame(),
            at: now(), target: t, interactive: name !== "" && name !== "body" && name !== "html", down: press !== null,
            windows: { __proto__: null, list: [], click: null }, press, held: null, own: false,
          };
          newGesture();
        } catch {
          // fail open
        }
      }, true);
    } catch {
      // key presses keep the last click's verdict
    }
    try {
      listenOn.addEventListener("submit", onSubmit, true);
      if (win.top === win && win.navigation) win.navigation.addEventListener("navigate", onNavigate);
    } catch {
      // not judged
    }
    // window.open with "noopener" gives no handle, so nobody can close that window.
    const noHandle = (features) => {
      const text = features == null ? "" : lower(StringFn(features));
      return apply(sIndexOf, text, ["noopener"]) >= 0 || apply(sIndexOf, text, ["noreferrer"]) >= 0;
    };
    if (typeof win.open !== "function") return;
    const nativeOpen = win.open;
    try {
      win.open = new Proxy(nativeOpen, {
        __proto__: null, apply(fn, self, args) {
          const call = [];
          for (let i = 0; i < args.length; i++) add(call, args[i]);
          // Coerce once outside the fail-open block so a stateful or throwing
          // toString() cannot pass judge() with one URL and open another.
          if (args.length > 0 && args[0] != null) call[0] = StringFn(args[0]);
          // The name and the features too: the browser gets the text that is judged here.
          for (let i = 1; i < 3; i++) if (call.length > i && call[i] != null) call[i] = StringFn(call[i]);
          const name = call.length > 1 && call[1] != null ? lower(call[1]) : "";
          const inPlace = name === "_self" || name === "_parent" || name === "_top";
          let empty = false;
          let suspect = false;
          let counted = false;
          try {
            if (flagOn()) {
              const address = call.length ? StringFn(call[0] == null ? "" : call[0]) : "";
              empty = address === "" || isBlank(address);
              suspect = empty && verdict("https://example.invalid/", false, true) !== null;
              if (verdict(call[0])) {
                blocked(address);
                return null;
              }
              const when = inPlace || empty ? null : second(address);
              const waits = when === "before" || (when !== null && when !== "after" && noHandle(call[2]));
              if (when === "after") blocked(address);
              else if (waits) {
                hold(address, () => {
                  opens += 1;
                  note(address);
                  apply(fn, self, call);
                });
              }
              if (when === "after" || waits) return null;
              const click = linkClick();
              const link = click && (click.link || click.press);
              if (link && !empty && !inPlace && samePage(address, link.url)) click.own = true;
              counted = !!freshClick();
              if (counted) opens += 1;
            }
          } catch {
            // fail open
          }
          const handle = apply(fn, self, call);
          try {
            if (flagOn() && !inPlace) {
              const fresh = !!handle && isNew(handle);
              // No window opened: the next one is not the second one of the click. With an
              // address, a window that was there already shows a new page: that counts.
              if (handle && !fresh && counted && (empty || isFrame(handle))) opens -= 1;
              if (suspect) {
                if (fresh) judgeEmpty();
              }
              else if (empty) {
                if (fresh) emptyBeside(handle, call.length > 1 ? call[1] : "");
              }
              else openedWindow(call[0], handle);
              if (empty || !handle) note(empty ? "" : call[0]);
            }
          } catch {
            // the window stays
          }
          return handle;
        },
      });
    } catch {
      // stays native
    }
  };
}

if (typeof window !== "undefined" && typeof document !== "undefined") {
  try {
    // Switch "guardPopups" over the private flag port (src/settings/flags.js;
    // never window messages, which the page can forge). Off until told otherwise.
    let on = false;
    const PORT_EVENT = "gk-p1";
    let port = null;
    let allowed = []; // domains whose windows may always open from this site
    let answer = null; // told which window to close
    // Read events through MessageEvent getters captured now, before any page
    // script runs: a page that later redefines MessageEvent.prototype.data or
    // .ports can then neither rewrite nor read the flags (review of M-1). Outside
    // a browser (tests) plain property reads are used.
    const applyFn = Reflect.apply;
    const meGetter = (k) => {
      const d = Object.getOwnPropertyDescriptor(MessageEvent.prototype, k);
      return d && typeof d.get === "function" ? d.get : null;
    };
    const dataGet = meGetter("data");
    const portsGet = meGetter("ports");
    // With the port in its hands the page could send this file a message of its own.
    // The browser marks its own ones, and nobody can change the mark.
    const mark = Object.getOwnPropertyDescriptor(new Event("x"), "isTrusted") || Object.getOwnPropertyDescriptor(Event.prototype, "isTrusted");
    const trusted = (m) => !mark || typeof mark.get !== "function" || applyFn(mark.get, m, []) === true;
    const dataOf = dataGet ? (m) => applyFn(dataGet, m, []) : (m) => m && m.data;
    const portsOf = portsGet ? (e) => applyFn(portsGet, e, []) : (e) => e && e.ports;
    const take = (event) => {
      const ps = portsOf(event);
      const p = ps && ps[0];
      if (port || !p) return;
      port = p;
      window.removeEventListener(PORT_EVENT, take, true);
      p.addEventListener("message", (m) => {
        if (!trusted(m)) return;
        const d = dataOf(m);
        const f = own(d, "f");
        const flag = own(f, "guardPopups");
        if (typeof flag === "boolean") {
          on = flag;
          allowed = own(f, "windows") || [];
        }
        const close = own(d, "close");
        if (answer && typeof close === "number") answer(close);
      });
      p.start();
    };
    window.addEventListener(PORT_EVENT, take, true);
    window.dispatchEvent(new Event("gk-r1"));
    const api = {};
    installPopupGuard(api);
    // "Blocked something" ping for the toolbar dot over the private port.
    const portPost = typeof MessagePort === "function" ? MessagePort.prototype.postMessage : null;
    const say = (message) => {
      try {
        if (port) applyFn(portPost || port.postMessage, port, [message]);
      } catch {
        // no dot, no answer
      }
    };
    const signal = (leaving, w) => say(leaving === true ? { g: "popup", leaving, w } : { g: "popup", w });
    const note = () => say({ script: true });
    const ask = (host, id) => say({ opened: host, id });
    const onAnswer = (f) => {
      answer = f;
    };
    const judgeEmpty = (leaving, click, ago) => say({ blank: true, leaving, click, ago });
    const takeBack = (leaving, ago) => say({ back: true, leaving, ago });
    api.install({ window, document, navigator: typeof navigator !== "undefined" ? navigator : null, location, flagOn: () => on, allowed: () => allowed, signal, note, ask, onAnswer, judgeEmpty, takeBack, oneWindowPerClick: !("mozInnerScreenX" in window) });
  } catch {
    // guard not installed
  }
}
})();

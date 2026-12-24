/**
 * What people with a longer first name are called: Mike for Michael, Mags for
 * Margaret. It is only a reason to ask whether somebody is meant, never to take
 * it for granted. Short forms that are names of their own by now, like Jack for
 * John or Nora for Eleanor, are left out: those are most often somebody else.
 */
const SHORT = `
abigail: abby abbie; abraham: abe; adelaide adeline: addie; agatha agnes: aggie; alan albert alfred: al; alejandra alejandro: ale alex;
alexander aleksandr: alex lex sasha xander; alexandra: alex lexi sasha; alexis: alex lexi; alice alison allison: allie ally; amanda: mandy;
andrew andreas: andy drew; angela angelica: angie; ann anna anne: annie; anthony: tony ant; antonia: toni; antonio: tony tono;
arthur: art artie; ashley: ash; augustine augustus: gus; barbara: barb barbie; beatrice beatriz: bea; benjamin: ben benny benji; bernadette bernard: bernie;
bradley: brad; brianna: bri; caroline carolina carolyn: caro; cameron: cam; cassandra: cass cassie; catherine: cate cathy; charles: charlie chuck chas; charlotte: charlie lottie char;
christian christine christina christopher: chris; christine christina: chrissy tina; clifford: cliff; constance: connie; cynthia: cindy;
daniel: dan danny; daniela danielle: dani; david: dave davey; deborah: deb debbie; delilah: lilah; dmitri dmitry: dima; dominic dominique: dom; donald: don donnie; dorothy: dot dottie; douglas: doug;
edgar edward edwin eduardo: ed eddie; edward: ned ted teddy; eduardo: lalo edu; ekaterina: katya; eleanor: ellie nell; elizabeth: liz lizzie lizzy beth betsy libby eliza ellie; ellen: ellie; emanuel emmanuel manuel: manny; emily emma: em emmy; evelyn: evie; ezekiel: zeke;
fernanda fernando: fer; florence: flo; frances francesca: fran frankie; francis: frank frankie; francisco: frank paco pancho cisco; frederick: fred freddie freddy;
gabriel: gabe; gabriela gabriella gabrielle: gabby gabi; geoffrey: geoff; gerald jerome: jerry; gertrude: trudy; giovanni: gio; gregory: greg; guadalupe: lupe; guillermo: memo; gwendolyn: gwen;
harold: hal harry; harriet: hattie; henry: hank; herbert: herb; howard: howie; ignacio: nacho; irving: irv; isabel isabela isabella isabelle: izzy bella belle isa; isaac: ike; ivan: vanya;
jacob: jake; jacqueline: jackie; james: jim jimmy; janet janice: jan; javier: javi; jeffrey: jeff; jennifer: jen jenn jenny; jeremiah jeremy: jem jerry; jessica: jess jessie; jillian: jill; joanna joanne: jo; johnathan jonathan: jon jonny johnny; john: johnny; jordan: jordy;
jose: pepe; joseph: joe joey; josephine: jo josie; joshua: josh; judith: judy; julia julian juliana julie juliet: jules; kassandra: kass kassie; katherine kathryn katharine: kate katie kat kathy kath; kathleen: kathy kath; kelsey: kels; kenneth: ken kenny; kimberly: kim; kristen kristin kristina kristine: kris krissy;
lawrence laurence: larry; leonard: len lenny leo; leonardo: leo; lillian: lil lily lilly; lindsay lindsey: linds; louis louisa louise: lou; lucas: luke; lucia lucille lucinda: lucy;
madeleine madeline madison: maddie maddy; magdalena: magda lena; malcolm: mal; marcus: marc; margaret: mags maggie meg marge margie peggy; margarita: rita; maria: mari; martin: marty; matilda: tilly; matthew: matt matty; maximilian maxine maxwell: max; megan: meg; melanie melissa: mel; melissa: missy;
michael: mike mikey mick micky; michelle: shelly shell; mikhail: misha; mildred: millie; mitchell: mitch; mohamed mohammad mohammed muhammad: mo moe; montgomery: monty;
nancy: nan; natalia: nat natasha; natalie: nat; nathan: nate; nathaniel: nate nat; nicholas: nick nicky nico; nicolas: nico nick; nicole: nic nicky nikki; nikolai: kolya; norman: norm;
oliver: ollie; olivia: liv livvy ollie; pamela: pam; patricia: pat patty tricia trish; patrick: pat paddy; penelope: penny; peter: pete; philip phillip: phil; priscilla: cilla; rachel: rach; rafael raphael: rafa rafe; randall randolph: randy; raymond: ray; rebecca: becca becky; reginald: reg reggie;
richard: rich richie rick ricky dick; robert: rob robbie bob bobby; roberta: bobbie; roberto: beto rob; rodney: rod; ronald: ron ronnie; rosalind rosalyn: roz; rose rosemary: rosie; russell: russ;
salvatore salvador: sal; samantha: sam sammy; samuel: sam sammy; sandra: sandy; santiago: santi; sebastian: seb bash; sharon: shaz; sophia sophie: soph; stanley: stan; stephanie: steph; stephen steven: steve stevie; stewart stuart: stew stu; susan susannah susanna suzanne: sue susie suzie suzy; sylvia: sylvie; tabitha: tabby;
tamara: tammy; tatiana: tanya; terence terrence: terry; teresa theresa: terry tess tessa; thaddeus: thad; theodora: theo thea dora; theodore: theo ted teddy; thomas: tom tommy; timothy: tim timmy; tobias: toby; valentina valeria valerie: val; vanessa: nessa; veronica: ronnie vero; victor: vic; victoria: vicky vicki tori; vincent vincenzo: vince vinny vin; virginia: ginny;
vladimir: vlad vova; walter: walt; wesley: wes; william: will bill billy willy; winifred: winnie; winston: win; ximena: xime; yekaterina: katya; zachary: zach zack zac`;

const shortFor = new Map<string, Set<string>>();
for (const line of SHORT.split(";")) {
  const [full = [], short = []] = line.split(":").map((names) => names.trim().split(/\s+/));
  for (const name of full) shortFor.set(name, new Set([...(shortFor.get(name) ?? []), ...short]));
}

/** Whether `short` is what somebody called `full` may go by. Both are one word the way `words` gives them. */
export const isShortName = (short: string, full: string): boolean => shortFor.get(full)?.has(short) ?? false;

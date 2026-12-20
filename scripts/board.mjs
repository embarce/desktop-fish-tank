// Starter visual direction, not a vendor delivery. Renders all named parts to a reusable board.
import sharp from 'sharp';
import fs from 'node:fs/promises';
const W = 646, H = 553;
const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1292" height="1320" viewBox="0 0 646 660">
<rect width="646" height="660" fill="#102b2a"/><rect x="0" y="586" width="646" height="74" fill="#e8eddf"/>
<defs>
<linearGradient id="water" x2=".2" y2="1"><stop stop-color="#346e70"/><stop offset=".48" stop-color="#1a5154"/><stop offset="1" stop-color="#062d33"/></linearGradient>
<radialGradient id="lamp" cx=".27" cy=".21" r=".7"><stop stop-color="#bfe5b0" stop-opacity=".43"/><stop offset=".63" stop-color="#9bc7b9" stop-opacity=".035"/><stop offset="1" stop-color="#9dcbb8" stop-opacity="0"/></radialGradient>
<radialGradient id="warm"><stop stop-color="#ffe5a7" stop-opacity=".48"/><stop offset="1" stop-color="#ffdfa0" stop-opacity="0"/></radialGradient>
<linearGradient id="sand" x2="0" y2="1"><stop stop-color="#6c9f87"/><stop offset=".43" stop-color="#2a6e65"/><stop offset="1" stop-color="#0b3c40"/></linearGradient>
<linearGradient id="rock" x2=".8" y2="1"><stop stop-color="#699886"/><stop offset=".29" stop-color="#376561"/><stop offset="1" stop-color="#0a343a"/></linearGradient>
<linearGradient id="scale" x2=".3" y2="1"><stop stop-color="#ffd28b"/><stop offset=".45" stop-color="#ebb05f"/><stop offset="1" stop-color="#ffe6bd"/></linearGradient>
<clipPath id="bottle"><path d="M79 481C60 461 51 401 60 338C67 273 88 193 153 129C194 89 248 48 313 47C387 45 465 65 515 126C553 170 576 247 570 333C570 398 559 462 549 482C513 476 487 483 449 481C397 476 362 484 308 481C238 475 193 483 133 482Z"/></clipPath>
</defs>
<g transform="translate(0,5)"><path fill="#020f10" opacity=".7" d="M111 515Q87 512 94 522Q191 545 305 538Q443 549 550 513L540 500Z"/></g>
<g clip-path="url(#bottle)">
<rect x="35" y="39" width="570" height="486" fill="url(#water)"/><rect x="35" y="39" width="570" height="486" fill="url(#lamp)"/>
<path d="M35 279Q92 237 135 254T226 250M222 263L247 262M276 228Q315 237 345 228L370 227M399 216L432 216M461 248Q503 221 552 245" stroke="#8dbfab" stroke-opacity=".42" stroke-width="7" fill="none" stroke-linecap="round"/>
<g fill="#b9d5bd" opacity=".15"><path d="M238 362l36-20 32 18-28 26Z"/><path d="M210 420l47-23 30 12-34 31Z"/><path d="M378 352l41-22 23 12-34 15Z"/></g>
<path d="M40 233Q83 201 130 210Q172 190 203 222L174 265 127 247 79 267 48 254M81 199Q128 174 151 189L136 202 103 212M210 199L252 173 273 195 250 209M386 193L406 190 427 204 415 211M456 170L482 176 501 196 466 186" fill="#1d5457" opacity=".68"/>
<path d="M26 328C92 324 114 288 156 294C183 287 200 321 225 306L244 331 205 338 165 321 89 352 58 392 20 389Z" fill="url(#rock)"/>
<path d="M33 376Q101 295 181 318Q218 343 140 368L118 426 360 455 555 357Q571 370 574 460L571 527H27Z" fill="url(#rock)"/>
<path d="M33 452Q167 419 302 445T575 409L570 531H32Z" fill="url(#sand)"/>
<path d="M35 462Q193 441 333 464T575 436" stroke="#a1c7a040" fill="none"/>
<path d="M84 486L104 468 119 470 111 491M349 484L378 462 393 471 431 457 446 493M412 488L437 478 464 494" fill="#2f5d5a" opacity=".8"/>
<ellipse cx="466" cy="421" rx="97" ry="76" fill="#062f35"/><path d="M347 478C365 407 407 365 470 355C535 344 571 384 574 460L551 479 453 483Z" fill="url(#rock)"/>
<path d="M401 476C377 452 388 417 415 386C420 370 437 355 458 355C491 352 516 377 526 404L522 463 468 476Z" fill="#093740"/><path d="M428 480C405 452 417 419 452 403C475 401 497 430 488 469L452 486Z" fill="#174e52"/>
<path d="M507 375Q537 365 553 389L536 401 510 391M376 402Q361 374 373 360L386 396M394 443L371 451 363 476 400 470" fill="#39766a" opacity=".8"/>
<ellipse cx="404" cy="496" rx="164" ry="15" fill="#9bc6a058" opacity=".23"/>
<g fill="none" stroke-linecap="round">
<path d="M53 1026C170 775 270 654 242 438M60 1026C139 818 244 672 215 510" stroke="#184748" stroke-width="21"/>
<g transform="translate(0,-346)"><path d="M72 1040C148 778 247 716 236 503" stroke="#2f776a" stroke-width="12"/><path d="M65 1034C142 810 199 731 188 570" stroke="#4c8e75" stroke-width="7"/>
<g fill="#6aa88a"><path d="M112 861Q75 801 38 837Q76 841 108 872Z"/><path d="M133 795Q132 743 85 748Q117 763 125 807Z"/><path d="M160 711Q182 662 209 687Q178 688 166 724Z"/><path d="M179 615Q167 562 133 573Q167 582 173 626Z"/><path d="M194 563Q215 525 241 539Q212 545 202 578Z"/><path d="M230 485Q225 443 196 455Q225 464 223 500Z"/><path d="M109 882Q146 825 181 849Q145 852 114 900Z"/><path d="M143 784Q175 737 207 758Q169 772 153 806Z"/></g></g>
<g transform="translate(20,-1142)"><path d="M941 1284C975 1056 1001 908 1028 624M969 1307C1048 1054 1082 821 1057 569" stroke="#316c68" stroke-width="9"/><g fill="#5b9988"><path d="M982 960Q1013 889 1047 911Q1006 925 991 977Z"/><path d="M1010 838Q1055 788 1078 800Q1040 830 1017 859Z"/><path d="M1022 724Q1051 660 1093 680Q1050 710 1033 747Z"/><path d="M1029 627Q1002 573 1038 545Q1033 600 1043 638Z"/><path d="M982 923Q947 876 927 910Q956 914 978 947Z"/><path d="M962 1084Q912 1032 901 1058Q926 1073 955 1110Z"/></g></g>
</g>
<g><g transform="translate(350,229) rotate(-8) scale(.88)"><path d="M-44 0Q-64 -9 -85 -29Q-75 -8 -72 0Q-72 12 -84 30Q-53 14 -44 4Z" fill="#a45130"/><path d="M-14 -15Q5 -48 34 -18Q12 -15 -14 -15M0 12Q20 38 41 18Q16 19 0 12" fill="#c27038"/><path d="M-49 2C-20 -26 23 -35 49 -8Q59 -3 47 9C18 30 -27 31 -49 2Z" fill="url(#scale)"/><path d="M-28 4Q14 -5 42 0" stroke="#fff0bf" stroke-opacity=".55" stroke-width="3" fill="none"/><path d="M-27 -2Q-30 10 -23 19M-5 -12Q-12 0 -5 19" stroke="#fff2bb" stroke-opacity=".23" stroke-width="2" fill="none"/><circle cx="34" cy="-7" r="9" fill="#fff0c5"/><circle cx="36" cy="-7" r="5" fill="#153735"/><circle cx="38" cy="-10" r="1.8" fill="white"/><path d="M47 5Q51 7 47 10" stroke="#874f28" stroke-width="2" fill="none"/><path d="M20 -11Q12 1 28 1" stroke="#ae7946" stroke-opacity=".6" stroke-width="2" fill="none"/></g>
<g transform="translate(416,296) rotate(11) scale(.74)"><path d="M-32 0Q-53 -2 -63 -15Q-54 0 -58 17Q-38 8 -30 4Z" fill="#276371"/><path d="M-7 -12Q5 -27 16 -10M-3 12Q8 26 23 10" fill="#4eaaad"/><path d="M-37 1C-9 -24 29 -20 47 -7Q51 3 39 9C5 19 -22 18 -37 1Z" fill="#62b9b0"/><path d="M-28 -1Q0 -9 21 -2M-20 8Q5 7 25 4" stroke="#e0efa4" stroke-opacity=".53" stroke-width="2" stroke-dasharray="2 6" fill="none"/><circle cx="33" cy="-5" r="7.8" fill="#ffe5ab"/><circle cx="35" cy="-5" r="4.3" fill="#1a3238"/><circle cx="36.4" cy="-7" r="1.6" fill="#fff6d7"/></g>
<g transform="translate(270,203) rotate(6) scale(.76)"><path d="M-48 0Q-68 -19 -76 -12L-58 3 -76 18Q-61 18 -43 4" fill="#3a6358"/><path d="M-17 -12Q-4 -33 15 -12" fill="#5a8768"/><path d="M-44 1Q-12 -21 38 -6Q49 0 35 10Q-6 22 -44 1Z" fill="#8dab79"/><path d="M-37 3Q0 15 31 5" stroke="#e1d29e" stroke-opacity=".73" stroke-width="5" fill="none"/><circle cx="28" cy="-4" r="8" fill="#e9dfa0"/><circle cx="31" cy="-4" r="4.2" fill="#1b3732"/><circle cx="32.7" cy="-6" r="1.5" fill="#fffde0"/></g></g>
</g>
<g clip-path="url(#bottle)"><ellipse cx="329" cy="108" rx="129" ry="17" fill="#174651" opacity=".45"/><path d="M185 70Q248 54 302 60" stroke="#cbe8c1" stroke-opacity=".2" stroke-width="1.7" fill="none" stroke-linecap="round"/>
<path d="M76 305C81 228 108 171 176 110" stroke="#e9f0c5" stroke-opacity=".30" stroke-width="2.8" fill="none"/><path d="M72 334Q70 371 78 405" stroke="#e9f0c5" stroke-opacity=".16" stroke-width="2" fill="none"/>
<path d="M566 318Q569 397 561 430" stroke="#99d9d1" stroke-opacity=".21" stroke-width="2.3" fill="none"/><path d="M57 448Q112 469 208 463Q333 479 442 465Q511 469 559 453" stroke="#b2ded1" stroke-opacity=".18" stroke-width="2" fill="none"/>
<ellipse cx="202" cy="370" rx="105" ry="61" fill="url(#warm)" opacity=".23" />
<ellipse cx="175" cy="325" rx="122" ry="98" fill="url(#lamp)" opacity=".5"/>
<g opacity=".63" fill="#e7edc5"><circle cx="210" cy="330" r="1.8"/><circle cx="272" cy="365" r="2.2"/><circle cx="251" cy="274" r="1.6"/><circle cx="187" cy="387" r="2.4"/><circle cx="311" cy="402" r="1.4"/><circle cx="265" cy="401" r="1.3"/><circle cx="401" cy="232" r="1.7"/><circle cx="367" cy="360" r="1.3"/><circle cx="215" cy="261" r="1"/></g>
</g>
<path d="M79 481C60 461 51 401 60 338C67 273 88 193 153 129C194 89 248 48 313 47C387 45 465 65 515 126C553 170 576 247 570 333C570 398 559 462 549 482C513 476 487 483 449 481C397 476 362 484 308 481C238 475 193 483 133 482Z" stroke="#b0dbc1" stroke-opacity=".57" stroke-width="2" fill="none"/>
<path d="M576 104Q600 86 601 133Q604 168 582 148" stroke="#e8c590" stroke-opacity=".50" stroke-width="1.7" fill="none"/>
<g fill="#e3c386"><circle cx="591" cy="119" r="3"/><circle cx="607" cy="146" r="2.4"/><circle cx="588" cy="165" r="1.2"/></g>
<g transform="translate(53,44)" fill="#ebf0d6"><ellipse cx="21" cy="19" rx="15" ry="2.6"/><g fill="none" stroke="#afd4c1" stroke-width="1.3"><ellipse cx="21" cy="19" rx="27" ry="5"/><ellipse cx="21" cy="19" rx="36" ry="7"/></g><g fill="#e5f3d1"><circle cx="18" cy="22" r="2.7"/><circle cx="29" cy="17" r="2.2"/></g></g>
<g transform="translate(502,63)" fill="#182e2b"><circle cx="12" cy="10" r="5"/><circle cx="26" cy="7" r="3.4"/><circle cx="4" cy="5" r="2"/></g>
<text x="29" y="621" font-family="Helvetica,Arial,sans-serif" font-size="17" letter-spacing="4" font-weight="600" fill="#174841">LANTERN TIDE / 01</text>
<text x="615" y="621" text-anchor="end" font-family="sans-serif" font-size="11" fill="#547569" letter-spacing="1.0">WARM LIGHT · COLD WATER · QUIET CURRENT</text>
<path d="M30 639H614" stroke="#6a9285" stroke-opacity=".42"/><text x="30" y="652" font-family="sans-serif" font-size="7.5" letter-spacing="1.35" fill="#547569">INTERNAL DIRECTION STUDIO  /  PROCEDURAL STARTER · NOT THE VENDOR DELIVERY</text>
</svg>`;
await fs.mkdir('docs/art',{recursive:true});
await sharp(Buffer.from(svg)).resize(775,792).png().toFile('docs/art/direction.png');
await sharp(Buffer.from(svg)).resize(323,330).png().toFile('.qa/direction-review.png');

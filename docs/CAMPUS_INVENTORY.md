# Campus inventory

Written by `npm run geo:report` from `shared/world/data`. Do not edit by hand.

Positions are metres east (x) and south (z) of each campus origin. How the data is made, and what was corrected by hand, is in [GEOSPATIAL_PIPELINE.md](GEOSPATIAL_PIPELINE.md). What is finished is in [BUILDING_COVERAGE.md](BUILDING_COVERAGE.md).

## How close it is to the map data

Differences between the game and its sources over the named buildings, as median, 95th percentile, and largest. They do not include the sources' own errors: nobody has surveyed the campuses for this.

| Campus | Building centre moved | Footprint area changed | Building heights | Ground height off |
| --- | --- | --- | --- | --- |
| Kennesaw Campus | 0.02 m, 0.04 m, 0.09 m | 0.1%, 0.3%, 0.4% | 33 of 86 as in the source, 45 corrected, 8 estimated from floors | 0.00 m, 0.00 m, 0.00 m |
| Marietta Campus | 0.02 m, 0.04 m, 0.09 m | 0.1%, 0.4%, 1.9% | 28 of 56 as in the source, 25 corrected, 3 estimated from floors | 0.00 m, 0.00 m, 0.00 m |

## Kennesaw Campus

86 named buildings, 11 unnamed campus structures, and 94 neighbouring buildings drawn for context. 368 road segments, 539 walks, 23 car parks, 53 lawns, pitches, woods, and ponds.

| Building | No. | Kind | Floors | Height | Centre (x, z) | Inside |
| --- | --- | --- | --- | --- | --- | --- |
| Austin Residence Complex 100 |  | housing | 4 | 13.8 m | -194, 489 | Yes |
| Austin Residence Complex 200 |  | housing | 4 | 13.8 m | -235, 510 | Yes |
| Austin Residence Complex 300 |  | housing | 4 | 13.8 m | -167, 544 | Yes |
| Austin Residence Complex 400 |  | housing | 4 | 13.8 m | -207, 565 | Yes |
| Austin Residence Complex 500 |  | housing | 4 | 13.8 m | -120, 615 | Yes |
| Austin Residence Complex 600 |  | housing | 4 | 13.8 m | -158, 646 | Yes |
| Austin Residence Complex 700 |  | housing | 4 | 13.8 m | -79, 646 | Yes |
| Austin Residence Complex 800 |  | housing | 4 | 13.8 m | -130, 689 | Yes |
| Austin Residence Complex 900 |  | housing | 4 | 13.8 m | -54, 684 | Yes |
| Austin Residence Complex 1000 |  | housing | 4 | 13.8 m | -101, 723 | Yes |
| Austin Residence Complex 1100 |  | housing | 4 | 13.8 m | -59, 727 | Yes |
| Austin Residence Complex 1200 |  | housing | 4 | 13.8 m | -10, 566 | Yes |
| Austin Residence Complex 1300 |  | housing | 4 | 13.8 m | -29, 479 | Yes |
| Austin Residence Complex 1400 |  | housing | 4 | 13.8 m | -104, 494 | Yes |
| Austin Residence Complex Town Hall |  | services | 2 | 8.1 m | -153, 587 | Yes |
| Auxillary Services & Programs |  | services | 1 | 5.0 m | -371, 135 | No |
| Bagwell Education Building | 580 | academic | 3 | 12.6 m | 178, -122 | Yes |
| Bailey Athletic Complex | 220 | recreation | 2 | 11.3 m | 75, 419 | Yes |
| Bailey Performance Center | 488 | student-life | 3 | 14.5 m | -89, -292 | Yes |
| Burruss Building | 560 | academic | 4 | 17.6 m | 91, -129 | Yes |
| Campus Services |  | services | 1 | 3.9 m | -201, 710 | Yes |
| Carmichael Student Center | 395 | student-life | 3 | 13.2 m | -26, -29 | Yes |
| Catholic Center at KSU |  | services | 1 | 5.2 m | -388, 209 | No |
| Center for Excellence in Teaching & Learning (CETL) |  | services | 1 | 6.2 m | -257, 622 | Yes |
| Central Parking Deck |  | parking | 8 | 32.2 m | 117, -387 | Parking |
| Clendenin Building | 275 | academic | 3 | 12.7 m | -69, 250 | Yes |
| Convocation Center | 590 | recreation | 3 | 14.5 m | 221, 133 | Yes |
| Covered Walkway |  | services | 1 | 3.6 m | -162, -5 | Open air |
| Cox Family Enterprise Center |  | services | 2 | 8.0 m | -398, 171 | No |
| Department of Event and Venue Management |  | services | 2 | 8.0 m | -266, 589 | Yes |
| Digital Learning Innovations |  | services | 1 | 6.2 m | -181, 737 | Yes |
| East Parking Deck |  | parking | 5 | 15.0 m | 180, 246 | Parking |
| English Building | 440 | academic | 3 | 12.7 m | -125, -140 | Yes |
| Hitting and Pitching Building | 230 | services | 1 | 5.3 m | 121, 412 | Athletics, not recreated inside |
| Horace W. Sturgis Library | 385 | academic | 3 | 11.1 m | -107, -8 | Yes |
| Hospitality House |  | services | 2 | 7.9 m | -296, 527 | Yes |
| Joel A. Katz Music and Entertainment Business Program |  | services | 1 | 4.2 m | -241, 654 | Yes |
| Kennesaw Hall | 585 | academic | 5 | 22.6 m | 208, -35 | Yes |
| KSU Place 1 |  | housing | 3 | 12.0 m | -139, -708 | Yes |
| KSU Place 2 |  | housing | 3 | 10.6 m | -134, -764 | Yes |
| KSU Place 3 |  | housing | 3 | 12.0 m | -180, -709 | Yes |
| KSU Place 4 |  | housing | 3 | 14.1 m | -100, -787 | Yes |
| KSU Place 5 |  | housing | 3 | 10.6 m | -53, -730 | Yes |
| KSU Place 6 |  | housing | 3 | 14.5 m | -79, -762 | Yes |
| KSU Place 7 |  | housing | 3 | 11.9 m | -93, -694 | Yes |
| KSU Place 8 |  | housing | 3 | 10.6 m | -210, -768 | Yes |
| KSU Place 9 |  | housing | 3 | 10.6 m | -209, -811 | Yes |
| KSU Place 10 |  | housing | 3 | 10.6 m | -213, -855 | Yes |
| KSU Place 11 |  | housing | 3 | 10.6 m | -210, -914 | No |
| KSU Place Apartments Club House |  | services | 1 | 7.8 m | -46, -685 | Yes |
| Legacy Gazebo | 410 | services | 1 | 5.2 m | -194, -111 | Open air |
| Leo Delle and Lex Jolley Lodge | 1055 | services | 2 | 8.0 m | -196, -403 | Yes |
| Mathematics & Statistics Building | 365 | academic | 3 | 11.1 m | -126, 53 | Yes |
| Mickey Dunn Stadium Grandstand | 208 | services | 1 | 6.0 m | 77, 551 | Open air |
| Morgan and Bailey Academic Learning Center | 480 | academic | 5 | 22.0 m | -21, -149 | Yes |
| Music Building | 491 | academic | 1 | 6.0 m | -8, -239 | Yes |
| North Parking Deck |  | parking | 5 | 15.0 m | -180, -621 | Parking |
| Office of Alumni Affairs and Alumni Association |  | services | 2 | 8.0 m | -222, 684 | Yes |
| Onyx Theater | 462 | student-life | 2 | 10.7 m | -92, -237 | Yes |
| Pilcher Building | 375 | academic | 2 | 8.1 m | -138, -8 | Yes |
| Prillaman Health Sciences | 520 | academic | 5 | 21.0 m | 65, -300 | Yes |
| Public Safety Building | 351 | services | 1 | 7.4 m | -225, 38 | Sensitive use, kept closed on purpose |
| School of Conflict Management |  | services | 2 | 8.0 m | -161, 764 | No |
| Science Building | 370 | academic | 5 | 19.0 m | -127, 238 | Yes |
| Science Laboratory | 105 | academic | 5 | 20.0 m | -117, 282 | Yes |
| Siegel Student Recreation & Activities Center | 290 | recreation | 2 | 13.5 m | 88, 153 | Yes |
| Social Sciences Building | 402 | academic | 5 | 20.0 m | -255, -65 | Yes |
| Technology Annex | 361 | services | 1 | 6.6 m | -177, 58 | Campus operations, kept closed on purpose |
| Technology Services | 1075 | services | 2 | 7.0 m | -193, -548 | Campus operations, kept closed on purpose |
| The Commons Dining Hall | 540 | dining | 2 | 13.4 m | 91, -189 | Yes |
| The Summit |  | housing | 4 | 13.8 m | -90, 392 | Yes |
| The Summit II | 235 | housing | 5 | 18.4 m | -17, 341 | Yes |
| University Hall | 430 | academic | 2 | 7.9 m | -127, -69 | Yes |
| University Village Deck Hall |  | housing | 4 | 19.5 m | -95, -624 | Yes |
| University Village East |  | housing | 5 | 23.4 m | 41, -558 | Yes |
| University Village Gate Hall |  | housing | 4 | 18.8 m | 15, -497 | Yes |
| University Village North |  | housing | 5 | 25.1 m | -3, -619 | Yes |
| University Village South |  | housing | 6 | 24.8 m | -75, -481 | Yes |
| University Village Suites |  | services | 5 | 20.5 m | 12, -588 | Tower |
| University Village West |  | housing | 5 | 24.8 m | -50, -546 | Yes |
| Visual Arts Building | 411 | academic | 3 | 12.7 m | -227, -215 | Yes |
| Wellstar Student Health Services Clinic |  | services | 2 | 8.0 m | -282, 558 | Yes |
| West Parking Deck |  | parking | 3 | 10.0 m | -292, 38 | Parking |
| Willingham Hall | 420 | academic | 2 | 7.4 m | -175, -72 | Yes |
| Wilson Building | 471 | student-life | 2 | 10.1 m | -66, -230 | Yes |
| Zuckerman Museum of Art | 492 | student-life | 2 | 14.8 m | -58, -309 | Yes |

## Marietta Campus

56 named buildings, 9 unnamed campus structures, and 82 neighbouring buildings drawn for context. 335 road segments, 300 walks, 34 car parks, 27 lawns, pitches, woods, and ponds.

| Building | No. | Kind | Floors | Height | Centre (x, z) | Inside |
| --- | --- | --- | --- | --- | --- | --- |
| Academic Building | 830 | academic | 3 | 14.0 m | -5, -64 | Yes |
| Administration Building | 900 | services | 1 | 6.2 m | 71, -207 | Yes |
| Architecture Building | 640 | academic | 3 | 12.5 m | 144, 165 | Yes |
| Atrium Building | 680 | academic | 3 | 12.5 m | 28, 16 | Yes |
| Baptist Union Center |  | services | 1 | 9.1 m | -199, -185 | Privately run |
| Civil and Environmental Engineering | 655 | academic | 1 | 6.4 m | 17, 234 | Yes |
| Civil Engineering Soils Lab |  | services | 1 | 4.8 m | 3, 268 | Research laboratory, kept closed on purpose |
| Commons 100 |  | housing | 3 | 12.6 m | 272, -5 | Yes |
| Commons 200 |  | housing | 3 | 12.6 m | 303, 34 | Yes |
| Commons 300 |  | housing | 3 | 10.6 m | 328, 74 | Yes |
| Commons 400 |  | housing | 3 | 12.8 m | 339, 110 | Yes |
| Commons 500 |  | housing | 3 | 13.6 m | 292, 113 | Yes |
| Commons 600 |  | housing | 3 | 10.6 m | 275, 64 | Yes |
| Community Center |  | services | 1 | 4.6 m | 229, -92 | Yes |
| Courtyard 1000 |  | housing | 4 | 13.8 m | 393, -161 | Yes |
| Courtyard 2000 |  | housing | 4 | 14.6 m | 334, -116 | Yes |
| Courtyard 3000 |  | housing | 4 | 14.7 m | 315, -167 | Yes |
| Crawford Lab Building | 846 | academic | 2 | 8.2 m | -106, -148 | Yes |
| Design I Building | 824 | academic | 2 | 9.5 m | -72, -26 | Yes |
| Design II Building | 820 | academic | 3 | 11.5 m | -68, -1 | Yes |
| Design Link |  | services | 2 | 8.4 m | -61, -9 | Link between buildings |
| Engineering Hornet Hub | 836 | academic | 1 | 5.7 m | -241, -122 | Yes |
| Engineering Technology Center | 840 | academic | 4 | 17.0 m | -198, -69 | Yes |
| Event Center | 635 | recreation | 1 | 9.7 m | 197, 220 | Yes |
| Grounds Storage Building | 780 | services | 1 | 4.5 m | -676, 138 | Campus operations, kept closed on purpose |
| Heatherington Engineering Lab | 834 | academic | 2 | 8.8 m | -74, -73 | Yes |
| Hornet Village 1 |  | housing | 4 | 13.6 m | -153, 105 | Yes |
| Hornet Village 2 |  | housing | 4 | 13.6 m | -80, 151 | Yes |
| Housing Center |  | services | 1 | 4.8 m | 221, -66 | Yes |
| Howell Residence Hall |  | housing | 4 | 13.0 m | 146, -39 | Yes |
| Joe Mack Wilson Student Center | 860 | student-life | 2 | 9.5 m | 3, -307 | Yes |
| Lawrence V. Johnson Library | 910 | academic | 3 | 11.5 m | 25, -146 | Yes |
| Library Rotunda |  | services | 2 | 11.4 m | 23, -121 | Link between buildings |
| Mathematics Building | 850 | academic | 2 | 6.6 m | -27, -232 | Yes |
| Norton Residence Hall | 920 | housing | 4 | 13.0 m | 115, -136 | Yes |
| P60 Parking Deck |  | parking | 4 | 12.0 m | -211, -5 | Parking |
| Pump House |  | services | 1 | 3.7 m | -41, 53 | Campus operations, kept closed on purpose |
| Recreation and Wellness Center | 955 | recreation | 1 | 9.0 m | 267, -384 | Yes |
| Resident Community Center |  | services | 1 | 6.0 m | 250, -57 | Too small for rooms |
| Robin and Doug Shore Innovation Center | 970 | services | 2 | 11.4 m | 131, -243 | Yes |
| Science Lab Annex |  | academic | 2 | 8.8 m | -110, -100 | Yes |
| Stingers Dining Hall | 806 | dining | 2 | 10.0 m | -167, 47 | Yes |
| Student Competition Team Building | 659 | academic | 1 | 6.3 m | -29, 291 | Yes |
| University Columns 1 |  | housing | 2 | 9.2 m | -401, 226 | Yes |
| University Columns 2 |  | housing | 2 | 9.4 m | -397, 249 | Yes |
| University Columns 3 |  | housing | 2 | 9.2 m | -388, 271 | Yes |
| University Columns 4 |  | housing | 2 | 9.2 m | -383, 293 | Yes |
| University Columns 5 |  | housing | 2 | 9.3 m | -405, 302 | Yes |
| University Columns 6 |  | housing | 2 | 9.1 m | -415, 282 | Yes |
| University Columns 7 |  | housing | 2 | 9.3 m | -424, 260 | Yes |
| University Columns 8 |  | housing | 2 | 9.5 m | -448, 256 | Yes |
| University Columns 9 |  | housing | 2 | 9.1 m | -470, 268 | Yes |
| University Columns 10 |  | housing | 2 | 9.1 m | -479, 291 | Yes |
| University Columns Activity Center |  | services | 2 | 6.6 m | -471, 394 | No |
| W. Claire Harris Textile Center | 650 | academic | 2 | 8.8 m | 59, 119 | Yes |
| Wilder Communications Center | 643 | services | 1 | 5.0 m | -41, 367 | Campus operations, kept closed on purpose |

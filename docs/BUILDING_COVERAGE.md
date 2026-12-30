# Building coverage

Written by `npm run geo:report`. Reviews by eye are recorded in `data/geo/reviews.json`. Do not edit by hand.

Statuses follow the project brief: Research pending, Geographic data verified, Exterior modeled, Exterior visually reviewed, Interior modeled, Interior accessible, Collision tested, Performance tested, Complete.

- **Collision tested** means `tests/unit/world.test.ts` walked from the front door to every room, seat, desk, and counter that can be used.
- **Complete** also needs somebody to have looked at the building from outside and inside.
- Outsides follow the real footprint and height. Materials and windows are our own reading of each building's type, not a survey.
- **Every interior is an approximation.** Floor counts are real where known. Rooms are invented to suit the building's purpose and never copy a floor plan. Private rooms in residences are not drawn: only lobbies, lounges, and corridors with locked doors.

## Kennesaw Campus

86 named buildings. All have verified geography and a modelled exterior; 0 exteriors have been reviewed by eye. 69 can be entered; 69 interiors have been reviewed by eye.

| Building | Status | Storeys inside | Rooms | Exterior seen | Interior seen |
| --- | --- | --- | --- | --- | --- |
| Austin Residence Complex 100 | Collision tested | 4 | 134 |  | Main room seen 2026-12-30 |
| Austin Residence Complex 200 | Collision tested | 4 | 136 |  | Main room seen 2026-12-30 |
| Austin Residence Complex 300 | Collision tested | 4 | 145 |  | Main room seen 2026-12-30 |
| Austin Residence Complex 400 | Collision tested | 4 | 133 |  | Main room seen 2026-12-30 |
| Austin Residence Complex 500 | Collision tested | 4 | 133 |  | Main room seen 2026-12-30 |
| Austin Residence Complex 600 | Collision tested | 4 | 152 |  | Main room seen 2026-12-30 |
| Austin Residence Complex 700 | Collision tested | 4 | 73 |  | Main room seen 2026-12-30 |
| Austin Residence Complex 800 | Collision tested | 4 | 72 |  | Main room seen 2026-12-30 |
| Austin Residence Complex 900 | Collision tested | 4 | 78 |  | Main room seen 2026-12-30 |
| Austin Residence Complex 1000 | Collision tested | 4 | 80 |  | Main room seen 2026-12-30 |
| Austin Residence Complex 1100 | Collision tested | 4 | 106 |  | Main room seen 2026-12-30 |
| Austin Residence Complex 1200 | Collision tested | 4 | 372 |  | Main room seen 2026-12-30 |
| Austin Residence Complex 1300 | Collision tested | 4 | 221 |  | Main room seen 2026-12-30 |
| Austin Residence Complex 1400 | Collision tested | 4 | 261 |  | Main room seen 2026-12-30 |
| Austin Residence Complex Town Hall | Collision tested | 2 | 23 |  | Main room seen 2026-12-30 |
| Auxillary Services & Programs | Exterior modeled |  |  |  |  |
| Bagwell Education Building | Collision tested | 3 | 114 |  | Main room seen 2026-12-30 |
| Bailey Athletic Complex | Collision tested | 1 | 4 |  | Main room seen 2026-12-30 |
| Bailey Performance Center | Collision tested | 1 | 8 |  | Main room seen 2026-12-30 |
| Burruss Building | Collision tested | 4 | 139 |  | Main room seen 2026-12-30 |
| Campus Services | Collision tested | 1 | 19 |  | Main room seen 2026-12-30 |
| Carmichael Student Center | Collision tested | 3 | 174 |  | Main room seen 2026-12-30 |
| Catholic Center at KSU | Exterior modeled |  |  |  |  |
| Center for Excellence in Teaching & Learning (CETL) | Collision tested | 2 | 37 |  | Main room seen 2026-12-30 |
| Central Parking Deck | Exterior modeled |  |  |  |  |
| Clendenin Building | Collision tested | 3 | 42 |  | Main room seen 2026-12-30 |
| Convocation Center | Collision tested | 1 | 9 |  | Main room seen 2026-12-30 |
| Covered Walkway | Exterior modeled |  |  |  |  |
| Cox Family Enterprise Center | Exterior modeled |  |  |  |  |
| Department of Event and Venue Management | Collision tested | 2 | 31 |  | Main room seen 2026-12-30 |
| Digital Learning Innovations | Collision tested | 2 | 33 |  | Main room seen 2026-12-30 |
| East Parking Deck | Exterior modeled |  |  |  |  |
| English Building | Collision tested | 3 | 169 |  | Main room seen 2026-12-30 |
| Hitting and Pitching Building | Exterior modeled |  |  |  |  |
| Horace W. Sturgis Library | Collision tested | 3 | 85 |  | Main room seen 2026-12-30 |
| Hospitality House | Collision tested | 2 | 23 |  | Main room seen 2026-12-30 |
| Joel A. Katz Music and Entertainment Business Program | Collision tested | 1 | 20 |  | Main room seen 2026-12-30 |
| Kennesaw Hall | Collision tested | 5 | 402 |  | Main room seen 2026-12-30 |
| KSU Place 1 | Collision tested | 3 | 53 |  | Main room seen 2026-12-30 |
| KSU Place 2 | Collision tested | 3 | 42 |  | Main room seen 2026-12-30 |
| KSU Place 3 | Collision tested | 3 | 42 |  | Main room seen 2026-12-30 |
| KSU Place 4 | Collision tested | 3 | 45 |  | Main room seen 2026-12-30 |
| KSU Place 5 | Collision tested | 3 | 46 |  | Main room seen 2026-12-30 |
| KSU Place 6 | Collision tested | 3 | 45 |  | Main room seen 2026-12-30 |
| KSU Place 7 | Collision tested | 3 | 42 |  | Main room seen 2026-12-30 |
| KSU Place 8 | Collision tested | 3 | 47 |  | Main room seen 2026-12-30 |
| KSU Place 9 | Collision tested | 3 | 41 |  | Main room seen 2026-12-30 |
| KSU Place 10 | Collision tested | 3 | 40 |  | Main room seen 2026-12-30 |
| KSU Place 11 | Exterior modeled |  |  |  |  |
| KSU Place Apartments Club House | Collision tested | 1 | 4 |  | Main room seen 2026-12-30 |
| Legacy Gazebo | Exterior modeled |  |  |  |  |
| Leo Delle and Lex Jolley Lodge | Collision tested | 2 | 24 |  | Main room seen 2026-12-30 |
| Mathematics & Statistics Building | Collision tested | 3 | 46 |  | Main room seen 2026-12-30 |
| Mickey Dunn Stadium Grandstand | Exterior modeled |  |  |  |  |
| Morgan and Bailey Academic Learning Center | Collision tested | 4 | 167 |  | Main room seen 2026-12-30 |
| Music Building | Collision tested | 1 | 11 |  | Main room seen 2026-12-30 |
| North Parking Deck | Exterior modeled |  |  |  |  |
| Office of Alumni Affairs and Alumni Association | Collision tested | 2 | 39 |  | Main room seen 2026-12-30 |
| Onyx Theater | Collision tested | 1 | 4 |  | Main room seen 2026-12-30 |
| Pilcher Building | Collision tested | 2 | 27 |  | Main room seen 2026-12-30 |
| Prillaman Health Sciences | Collision tested | 5 | 408 |  | Main room seen 2026-12-30 |
| Public Safety Building | Exterior modeled |  |  |  |  |
| School of Conflict Management | Exterior modeled |  |  |  |  |
| Science Building | Collision tested | 5 | 294 |  | Main room seen 2026-12-30 |
| Science Laboratory | Collision tested | 5 | 147 |  | Main room seen 2026-12-30 |
| Siegel Student Recreation & Activities Center | Collision tested | 1 | 56 |  | Main room seen 2026-12-30 |
| Social Sciences Building | Collision tested | 5 | 248 |  | Main room seen 2026-12-30 |
| Summit II | Collision tested | 1 | 73 |  | Main room seen 2026-12-30 |
| Technology Annex | Exterior modeled |  |  |  |  |
| Technology Services | Exterior modeled |  |  |  |  |
| The Commons Dining Hall | Collision tested | 2 | 69 |  | Main room seen 2026-12-30 |
| The Summit | Collision tested | 4 | 398 |  | Main room seen 2026-12-30 |
| University Hall | Collision tested | 2 | 30 |  | Main room seen 2026-12-30 |
| University Village Deck Hall | Collision tested | 4 | 290 |  | Main room seen 2026-12-30 |
| University Village East | Collision tested | 5 | 637 |  | Main room seen 2026-12-30 |
| University Village Gate Hall | Collision tested | 4 | 120 |  | Main room seen 2026-12-30 |
| University Village North | Collision tested | 5 | 598 |  | Main room seen 2026-12-30 |
| University Village South | Collision tested | 5 | 621 |  | Main room seen 2026-12-30 |
| University Village Suites | Exterior modeled |  |  |  |  |
| University Village West | Collision tested | 5 | 726 |  | Main room seen 2026-12-30 |
| Visual Arts Building | Collision tested | 3 | 87 |  | Main room seen 2026-12-30 |
| Wellstar Student Health Services Clinic | Collision tested | 2 | 24 |  | Main room seen 2026-12-30 |
| West Parking Deck | Exterior modeled |  |  |  |  |
| Willingham Hall | Collision tested | 2 | 28 |  | Main room seen 2026-12-30 |
| Wilson Building | Collision tested | 1 | 5 |  | Main room seen 2026-12-30 |
| Zuckerman Museum of Art | Collision tested | 1 | 19 |  | Main room seen 2026-12-30 |

## Marietta Campus

56 named buildings. All have verified geography and a modelled exterior; 0 exteriors have been reviewed by eye. 46 can be entered; 46 interiors have been reviewed by eye.

| Building | Status | Storeys inside | Rooms | Exterior seen | Interior seen |
| --- | --- | --- | --- | --- | --- |
| Academic Building | Collision tested | 3 | 119 |  | Main room seen 2026-12-30 |
| Administration Building | Collision tested | 1 | 43 |  | Main room seen 2026-12-30 |
| Architecture Building | Collision tested | 3 | 141 |  | Main room seen 2026-12-30 |
| Atrium Building | Collision tested | 3 | 174 |  | Main room seen 2026-12-30 |
| Baptist Union Center | Exterior modeled |  |  |  |  |
| Civil and Environmental Engineering | Collision tested | 1 | 20 |  | Main room seen 2026-12-30 |
| Civil Engineering Soils Lab | Exterior modeled |  |  |  |  |
| Commons 100 | Collision tested | 3 | 74 |  | Main room seen 2026-12-30 |
| Commons 200 | Collision tested | 3 | 75 |  | Main room seen 2026-12-30 |
| Commons 300 | Collision tested | 3 | 68 |  | Main room seen 2026-12-30 |
| Commons 400 | Collision tested | 3 | 49 |  | Main room seen 2026-12-30 |
| Commons 500 | Collision tested | 3 | 106 |  | Main room seen 2026-12-30 |
| Commons 600 | Collision tested | 3 | 94 |  | Main room seen 2026-12-30 |
| Community Center | Collision tested | 1 | 5 |  | Main room seen 2026-12-30 |
| Courtyard 1000 | Collision tested | 4 | 386 |  | Main room seen 2026-12-30 |
| Courtyard 2000 | Collision tested | 4 | 263 |  | Main room seen 2026-12-30 |
| Courtyard 3000 | Collision tested | 4 | 269 |  | Main room seen 2026-12-30 |
| Crawford Lab Building | Collision tested | 2 | 47 |  | Main room seen 2026-12-30 |
| Design I Building | Collision tested | 2 | 46 |  | Main room seen 2026-12-30 |
| Design II Building | Collision tested | 3 | 92 |  | Main room seen 2026-12-30 |
| Design Link | Exterior modeled |  |  |  |  |
| Engineering Hornet Hub | Collision tested | 3 | 66 |  | Main room seen 2026-12-30 |
| Engineering Technology Center | Collision tested | 4 | 194 |  | Main room seen 2026-12-30 |
| Event Center | Collision tested | 1 | 6 |  | Main room seen 2026-12-30 |
| Grounds Storage Building | Exterior modeled |  |  |  |  |
| Heatherington Engineering Lab | Collision tested | 2 | 40 |  | Main room seen 2026-12-30 |
| Hornet Village 1 | Collision tested | 4 | 244 |  | Main room seen 2026-12-30 |
| Hornet Village 2 | Collision tested | 4 | 278 |  | Main room seen 2026-12-30 |
| Housing Center | Collision tested | 1 | 13 |  | Main room seen 2026-12-30 |
| Howell Residence Hall | Collision tested | 4 | 197 |  | Main room seen 2026-12-30 |
| Joe Mack Wilson Student Center | Collision tested | 2 | 113 |  | Main room seen 2026-12-30 |
| Lawrence V. Johnson Library | Collision tested | 3 | 95 |  | Main room seen 2026-12-30 |
| Library Rotunda | Exterior modeled |  |  |  |  |
| Mathematics Building | Collision tested | 2 | 50 |  | Main room seen 2026-12-30 |
| Norton Residence Hall | Collision tested | 4 | 217 |  | Main room seen 2026-12-30 |
| P60 Parking Deck | Exterior modeled |  |  |  |  |
| Pump House | Exterior modeled |  |  |  |  |
| Recreation and Wellness Center | Collision tested | 1 | 14 |  | Main room seen 2026-12-30 |
| Resident Community Center | Exterior modeled |  |  |  |  |
| Robin and Doug Shore Innovation Center | Collision tested | 2 | 162 |  | Main room seen 2026-12-30 |
| Science Lab Annex | Collision tested | 2 | 15 |  | Main room seen 2026-12-30 |
| Stingers Dining Hall | Collision tested | 2 | 22 |  | Main room seen 2026-12-30 |
| Student Competition Team Building | Collision tested | 1 | 14 |  | Main room seen 2026-12-30 |
| University Columns 1 | Collision tested | 2 | 13 |  | Main room seen 2026-12-30 |
| University Columns 2 | Collision tested | 2 | 15 |  | Main room seen 2026-12-30 |
| University Columns 3 | Collision tested | 2 | 13 |  | Main room seen 2026-12-30 |
| University Columns 4 | Collision tested | 2 | 15 |  | Main room seen 2026-12-30 |
| University Columns 5 | Collision tested | 2 | 15 |  | Main room seen 2026-12-30 |
| University Columns 6 | Collision tested | 2 | 14 |  | Main room seen 2026-12-30 |
| University Columns 7 | Collision tested | 2 | 14 |  | Main room seen 2026-12-30 |
| University Columns 8 | Collision tested | 2 | 17 |  | Main room seen 2026-12-30 |
| University Columns 9 | Collision tested | 2 | 16 |  | Main room seen 2026-12-30 |
| University Columns 10 | Collision tested | 2 | 16 |  | Main room seen 2026-12-30 |
| University Columns Activity Center | Exterior modeled |  |  |  |  |
| W. Claire Harris Textile Center | Collision tested | 2 | 68 |  | Main room seen 2026-12-30 |
| Wilder Communications Center | Exterior modeled |  |  |  |  |

## Not in the game

KSU Center, the Sports and Entertainment Park with Fifth Third Stadium, Town Point, Chastain Pointe, and Paulding are separate sites outside the two campus maps.

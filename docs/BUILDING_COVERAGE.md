# Building coverage

Written by `npm run geo:report`. Reviews by eye are recorded in `data/geo/reviews.json`. Do not edit by hand.

Statuses follow the project brief: Research pending, Geographic data verified, Exterior modeled, Exterior visually reviewed, Interior modeled, Interior accessible, Collision tested, Performance tested, Complete.

- **Collision tested** means `tests/unit/world.test.ts` walked from the front door to every room, seat, desk, and counter that can be used.
- **Complete** also needs somebody to have looked at the building from outside and inside.
- Outsides follow the real footprint and height. Materials and windows are our own reading of each building's type, not a survey.
- **Every interior is an approximation.** Floor counts are real where known. Rooms are invented to suit the building's purpose and never copy a floor plan. Private rooms in residences are not drawn: only lobbies, lounges, and corridors with locked doors.

## Kennesaw Campus

86 named buildings. All have verified geography and a modelled exterior; 0 exteriors have been reviewed by eye. 69 can be entered; 0 interiors have been reviewed by eye.

| Building | Status | Storeys inside | Rooms | Exterior seen | Interior seen |
| --- | --- | --- | --- | --- | --- |
| Austin Residence Complex 100 | Collision tested | 4 | 134 |  |  |
| Austin Residence Complex 200 | Collision tested | 4 | 136 |  |  |
| Austin Residence Complex 300 | Collision tested | 4 | 145 |  |  |
| Austin Residence Complex 400 | Collision tested | 4 | 133 |  |  |
| Austin Residence Complex 500 | Collision tested | 4 | 133 |  |  |
| Austin Residence Complex 600 | Collision tested | 4 | 152 |  |  |
| Austin Residence Complex 700 | Collision tested | 4 | 73 |  |  |
| Austin Residence Complex 800 | Collision tested | 4 | 72 |  |  |
| Austin Residence Complex 900 | Collision tested | 4 | 78 |  |  |
| Austin Residence Complex 1000 | Collision tested | 4 | 80 |  |  |
| Austin Residence Complex 1100 | Collision tested | 4 | 106 |  |  |
| Austin Residence Complex 1200 | Collision tested | 4 | 372 |  |  |
| Austin Residence Complex 1300 | Collision tested | 4 | 221 |  |  |
| Austin Residence Complex 1400 | Collision tested | 4 | 261 |  |  |
| Austin Residence Complex Town Hall | Collision tested | 2 | 23 |  |  |
| Auxillary Services & Programs | Exterior modeled |  |  |  |  |
| Bagwell Education Building | Collision tested | 3 | 114 |  |  |
| Bailey Athletic Complex | Collision tested | 1 | 4 |  |  |
| Bailey Performance Center | Collision tested | 1 | 8 |  |  |
| Burruss Building | Collision tested | 4 | 139 |  |  |
| Campus Services | Collision tested | 1 | 19 |  |  |
| Carmichael Student Center | Collision tested | 3 | 174 |  |  |
| Catholic Center at KSU | Exterior modeled |  |  |  |  |
| Center for Excellence in Teaching & Learning (CETL) | Collision tested | 2 | 37 |  |  |
| Central Parking Deck | Exterior modeled |  |  |  |  |
| Clendenin Building | Collision tested | 3 | 42 |  |  |
| Convocation Center | Collision tested | 1 | 9 |  |  |
| Covered Walkway | Exterior modeled |  |  |  |  |
| Cox Family Enterprise Center | Exterior modeled |  |  |  |  |
| Department of Event and Venue Management | Collision tested | 2 | 31 |  |  |
| Digital Learning Innovations | Collision tested | 2 | 33 |  |  |
| East Parking Deck | Exterior modeled |  |  |  |  |
| English Building | Collision tested | 3 | 169 |  |  |
| Hitting and Pitching Building | Exterior modeled |  |  |  |  |
| Horace W. Sturgis Library | Collision tested | 3 | 85 |  |  |
| Hospitality House | Collision tested | 2 | 23 |  |  |
| Joel A. Katz Music and Entertainment Business Program | Collision tested | 1 | 20 |  |  |
| Kennesaw Hall | Collision tested | 5 | 402 |  |  |
| KSU Place 1 | Collision tested | 3 | 53 |  |  |
| KSU Place 2 | Collision tested | 3 | 42 |  |  |
| KSU Place 3 | Collision tested | 3 | 42 |  |  |
| KSU Place 4 | Collision tested | 3 | 45 |  |  |
| KSU Place 5 | Collision tested | 3 | 46 |  |  |
| KSU Place 6 | Collision tested | 3 | 45 |  |  |
| KSU Place 7 | Collision tested | 3 | 42 |  |  |
| KSU Place 8 | Collision tested | 3 | 47 |  |  |
| KSU Place 9 | Collision tested | 3 | 41 |  |  |
| KSU Place 10 | Collision tested | 3 | 40 |  |  |
| KSU Place 11 | Exterior modeled |  |  |  |  |
| KSU Place Apartments Club House | Collision tested | 1 | 4 |  |  |
| Legacy Gazebo | Exterior modeled |  |  |  |  |
| Leo Delle and Lex Jolley Lodge | Collision tested | 2 | 24 |  |  |
| Mathematics & Statistics Building | Collision tested | 3 | 46 |  |  |
| Mickey Dunn Stadium Grandstand | Exterior modeled |  |  |  |  |
| Morgan and Bailey Academic Learning Center | Collision tested | 4 | 167 |  |  |
| Music Building | Collision tested | 1 | 11 |  |  |
| North Parking Deck | Exterior modeled |  |  |  |  |
| Office of Alumni Affairs and Alumni Association | Collision tested | 2 | 39 |  |  |
| Onyx Theater | Collision tested | 1 | 4 |  |  |
| Pilcher Building | Collision tested | 2 | 27 |  |  |
| Prillaman Health Sciences | Collision tested | 5 | 408 |  |  |
| Public Safety Building | Exterior modeled |  |  |  |  |
| School of Conflict Management | Exterior modeled |  |  |  |  |
| Science Building | Collision tested | 5 | 294 |  |  |
| Science Laboratory | Collision tested | 5 | 147 |  |  |
| Siegel Student Recreation & Activities Center | Collision tested | 1 | 56 |  |  |
| Social Sciences Building | Collision tested | 5 | 248 |  |  |
| Summit II | Collision tested | 1 | 73 |  |  |
| Technology Annex | Exterior modeled |  |  |  |  |
| Technology Services | Exterior modeled |  |  |  |  |
| The Commons Dining Hall | Collision tested | 2 | 69 |  |  |
| The Summit | Collision tested | 4 | 398 |  |  |
| University Hall | Collision tested | 2 | 30 |  |  |
| University Village Deck Hall | Collision tested | 4 | 290 |  |  |
| University Village East | Collision tested | 5 | 637 |  |  |
| University Village Gate Hall | Collision tested | 4 | 120 |  |  |
| University Village North | Collision tested | 5 | 598 |  |  |
| University Village South | Collision tested | 5 | 621 |  |  |
| University Village Suites | Exterior modeled |  |  |  |  |
| University Village West | Collision tested | 5 | 726 |  |  |
| Visual Arts Building | Collision tested | 3 | 87 |  |  |
| Wellstar Student Health Services Clinic | Collision tested | 2 | 24 |  |  |
| West Parking Deck | Exterior modeled |  |  |  |  |
| Willingham Hall | Collision tested | 2 | 28 |  |  |
| Wilson Building | Collision tested | 1 | 5 |  |  |
| Zuckerman Museum of Art | Collision tested | 1 | 19 |  |  |

## Marietta Campus

56 named buildings. All have verified geography and a modelled exterior; 0 exteriors have been reviewed by eye. 46 can be entered; 0 interiors have been reviewed by eye.

| Building | Status | Storeys inside | Rooms | Exterior seen | Interior seen |
| --- | --- | --- | --- | --- | --- |
| Academic Building | Collision tested | 3 | 119 |  |  |
| Administration Building | Collision tested | 1 | 43 |  |  |
| Architecture Building | Collision tested | 3 | 141 |  |  |
| Atrium Building | Collision tested | 3 | 174 |  |  |
| Baptist Union Center | Exterior modeled |  |  |  |  |
| Civil and Environmental Engineering | Collision tested | 1 | 20 |  |  |
| Civil Engineering Soils Lab | Exterior modeled |  |  |  |  |
| Commons 100 | Collision tested | 3 | 74 |  |  |
| Commons 200 | Collision tested | 3 | 75 |  |  |
| Commons 300 | Collision tested | 3 | 68 |  |  |
| Commons 400 | Collision tested | 3 | 49 |  |  |
| Commons 500 | Collision tested | 3 | 106 |  |  |
| Commons 600 | Collision tested | 3 | 94 |  |  |
| Community Center | Collision tested | 1 | 5 |  |  |
| Courtyard 1000 | Collision tested | 4 | 386 |  |  |
| Courtyard 2000 | Collision tested | 4 | 263 |  |  |
| Courtyard 3000 | Collision tested | 4 | 269 |  |  |
| Crawford Lab Building | Collision tested | 2 | 47 |  |  |
| Design I Building | Collision tested | 2 | 46 |  |  |
| Design II Building | Collision tested | 3 | 92 |  |  |
| Design Link | Exterior modeled |  |  |  |  |
| Engineering Hornet Hub | Collision tested | 3 | 66 |  |  |
| Engineering Technology Center | Collision tested | 4 | 194 |  |  |
| Event Center | Collision tested | 1 | 6 |  |  |
| Grounds Storage Building | Exterior modeled |  |  |  |  |
| Heatherington Engineering Lab | Collision tested | 2 | 40 |  |  |
| Hornet Village 1 | Collision tested | 4 | 244 |  |  |
| Hornet Village 2 | Collision tested | 4 | 278 |  |  |
| Housing Center | Collision tested | 1 | 13 |  |  |
| Howell Residence Hall | Collision tested | 4 | 197 |  |  |
| Joe Mack Wilson Student Center | Collision tested | 2 | 113 |  |  |
| Lawrence V. Johnson Library | Collision tested | 3 | 95 |  |  |
| Library Rotunda | Exterior modeled |  |  |  |  |
| Mathematics Building | Collision tested | 2 | 50 |  |  |
| Norton Residence Hall | Collision tested | 4 | 217 |  |  |
| P60 Parking Deck | Exterior modeled |  |  |  |  |
| Pump House | Exterior modeled |  |  |  |  |
| Recreation and Wellness Center | Collision tested | 1 | 14 |  |  |
| Resident Community Center | Exterior modeled |  |  |  |  |
| Robin and Doug Shore Innovation Center | Collision tested | 2 | 162 |  |  |
| Science Lab Annex | Collision tested | 2 | 15 |  |  |
| Stingers Dining Hall | Collision tested | 2 | 22 |  |  |
| Student Competition Team Building | Collision tested | 1 | 14 |  |  |
| University Columns 1 | Collision tested | 2 | 13 |  |  |
| University Columns 2 | Collision tested | 2 | 15 |  |  |
| University Columns 3 | Collision tested | 2 | 13 |  |  |
| University Columns 4 | Collision tested | 2 | 15 |  |  |
| University Columns 5 | Collision tested | 2 | 15 |  |  |
| University Columns 6 | Collision tested | 2 | 14 |  |  |
| University Columns 7 | Collision tested | 2 | 14 |  |  |
| University Columns 8 | Collision tested | 2 | 17 |  |  |
| University Columns 9 | Collision tested | 2 | 16 |  |  |
| University Columns 10 | Collision tested | 2 | 16 |  |  |
| University Columns Activity Center | Exterior modeled |  |  |  |  |
| W. Claire Harris Textile Center | Collision tested | 2 | 68 |  |  |
| Wilder Communications Center | Exterior modeled |  |  |  |  |

## Not in the game

KSU Center, the Sports and Entertainment Park with Fifth Third Stadium, Town Point, Chastain Pointe, and Paulding are separate sites outside the two campus maps.

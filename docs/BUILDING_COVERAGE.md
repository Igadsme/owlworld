# Building coverage

Written by `npm run geo:report`. Reviews by eye are recorded in `data/geo/reviews.json`. Do not edit by hand.

Statuses follow the project brief: Research pending, Geographic data verified, Exterior modeled, Exterior visually reviewed, Interior modeled, Interior accessible, Collision tested, Performance tested, Complete.

- **Collision tested** means `tests/unit/world.test.ts` walked from the front door to every room, seat, desk, and counter that can be used.
- **Complete** also needs somebody to have looked at the building from outside and inside. *Front not verified* means the outside was never compared with a picture of the real building.
- Outsides follow the real footprint and height. The Front column says where the design came from: a photograph, a published description, or only the building's type and campus. None is a survey.
- **Every interior is an approximation.** Floor counts are real where known. Rooms are invented to suit the building's purpose and never copy a floor plan. Private rooms in residences are not drawn: only lobbies, lounges, and corridors with locked doors.

## Shares

| Buildings | Kennesaw Campus | Marietta Campus | Both |
| --- | --- | --- | --- |
| Geography verified | 86 of 86 (100%) | 56 of 56 (100%) | 142 of 142 (100%) |
| Exterior modelled | 86 of 86 (100%) | 56 of 56 (100%) | 142 of 142 (100%) |
| Front read off photographs | 57 of 86 (66%) | 39 of 56 (70%) | 96 of 142 (68%) |
| Front from published text | 2 of 86 (2%) | 0 of 56 (0%) | 2 of 142 (1%) |
| Front invented, by type or for this building | 27 of 86 (31%) | 17 of 56 (30%) | 44 of 142 (31%) |
| Exterior reviewed by eye | 85 of 86 (99%) | 56 of 56 (100%) | 141 of 142 (99%) |
| Can be entered (invented rooms) | 69 of 86 (80%) | 46 of 56 (82%) | 115 of 142 (81%) |
| Checked against the real place by a person | 0 of 86 (0%) | 0 of 56 (0%) | 0 of 142 (0%) |

## Kennesaw Campus

86 named buildings. All have verified geography and a modelled exterior; 85 exteriors have been reviewed by eye. 69 can be entered; 69 interiors have been reviewed by eye.

| Building | Status | Storeys inside | Rooms | Front | Exterior seen | Interior seen |
| --- | --- | --- | --- | --- | --- | --- |
| Austin Residence Complex 100 | Complete | 4 | 134 | Read off photographs | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| Austin Residence Complex 200 | Complete | 4 | 136 | Read off photographs | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| Austin Residence Complex 300 | Complete | 4 | 145 | Read off photographs | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| Austin Residence Complex 400 | Complete | 4 | 133 | Read off photographs | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| Austin Residence Complex 500 | Complete | 4 | 133 | Read off photographs | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| Austin Residence Complex 600 | Complete | 4 | 152 | Read off photographs | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| Austin Residence Complex 700 | Complete | 4 | 73 | Read off photographs | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| Austin Residence Complex 800 | Complete | 4 | 72 | Read off photographs | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| Austin Residence Complex 900 | Complete | 4 | 78 | Read off photographs | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| Austin Residence Complex 1000 | Complete | 4 | 80 | Read off photographs | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| Austin Residence Complex 1100 | Complete | 4 | 106 | Read off photographs | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| Austin Residence Complex 1200 | Complete | 4 | 372 | Read off photographs | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| Austin Residence Complex 1300 | Complete | 4 | 221 | Read off photographs | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| Austin Residence Complex 1400 | Complete | 4 | 261 | Read off photographs | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| Austin Residence Complex Town Hall | Complete | 2 | 17 | Read off photographs | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| Auxillary Services & Programs | Exterior visually reviewed |  |  | By type and campus | Seen from the ground 2026-12-30 |  |
| Bagwell Education Building | Complete | 3 | 114 | Read off photographs | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| Bailey Athletic Complex | Complete, front not verified | 1 | 4 | By type and campus | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| Bailey Performance Center | Complete | 1 | 8 | Read off photographs | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| Burruss Building | Complete | 4 | 139 | Read off photographs | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| Campus Services | Complete, front not verified | 1 | 19 | By type and campus | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| Carmichael Student Center | Complete | 3 | 183 | Read off photographs | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| Catholic Center at KSU | Exterior visually reviewed |  |  | By type and campus | Seen from the ground 2026-12-30 |  |
| Center for Excellence in Teaching & Learning (CETL) | Complete | 1 | 18 | Read off photographs | Compared with photographs 2026-12-31 | Main room seen 2026-12-30 |
| Central Parking Deck | Exterior visually reviewed |  |  | Read off photographs | Compared with photographs 2026-12-31 |  |
| Clendenin Building | Complete | 3 | 42 | Read off photographs | Compared with photographs 2026-12-31 | Main room seen 2026-12-30 |
| Convocation Center | Complete | 1 | 9 | Read off photographs | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| Covered Walkway | Exterior modeled |  |  | By type and campus |  |  |
| Cox Family Enterprise Center | Exterior visually reviewed |  |  | By type and campus | Seen from the ground 2026-12-30 |  |
| Department of Event and Venue Management | Complete, front not verified | 2 | 31 | By type and campus | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| Digital Learning Innovations | Complete | 1 | 17 | Read off photographs | Compared with photographs 2026-12-31 | Main room seen 2026-12-30 |
| East Parking Deck | Exterior visually reviewed |  |  | By type and campus | Seen from the ground 2026-12-30 |  |
| English Building | Complete, front not verified | 3 | 169 | From published text | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| Hitting and Pitching Building | Exterior visually reviewed |  |  | By type and campus | Seen from the ground 2026-12-30 |  |
| Horace W. Sturgis Library | Complete | 3 | 85 | Read off photographs | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| Hospitality House | Complete, front not verified | 2 | 23 | By type and campus | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| Joel A. Katz Music and Entertainment Business Program | Complete, front not verified | 1 | 20 | By type and campus | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| Kennesaw Hall | Complete | 5 | 402 | Read off photographs | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| KSU Place 1 | Complete | 3 | 53 | Read off photographs | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| KSU Place 2 | Complete | 3 | 42 | Read off photographs | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| KSU Place 3 | Complete | 3 | 42 | Read off photographs | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| KSU Place 4 | Complete | 3 | 45 | Read off photographs | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| KSU Place 5 | Complete | 3 | 46 | Read off photographs | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| KSU Place 6 | Complete | 3 | 45 | Read off photographs | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| KSU Place 7 | Complete | 3 | 42 | Read off photographs | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| KSU Place 8 | Complete | 3 | 47 | Read off photographs | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| KSU Place 9 | Complete | 3 | 41 | Read off photographs | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| KSU Place 10 | Complete | 3 | 40 | Read off photographs | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| KSU Place 11 | Exterior visually reviewed |  |  | Read off photographs | Seen from the ground 2026-12-30 |  |
| KSU Place Apartments Club House | Complete, front not verified | 1 | 4 | By type and campus | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| Legacy Gazebo | Exterior visually reviewed |  |  | Read off photographs | Compared with photographs 2026-12-31 |  |
| Leo Delle and Lex Jolley Lodge | Complete, front not verified | 2 | 24 | By type and campus | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| Mathematics & Statistics Building | Complete | 3 | 46 | Read off photographs | Compared with photographs 2026-12-31 | Main room seen 2026-12-30 |
| Mickey Dunn Stadium Grandstand | Exterior visually reviewed |  |  | Read off photographs | Compared with photographs 2026-12-31 |  |
| Morgan and Bailey Academic Learning Center | Complete | 5 | 209 | Read off photographs | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| Music Building | Complete, front not verified | 1 | 11 | By type and campus | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| North Parking Deck | Exterior visually reviewed |  |  | By type and campus | Seen from the ground 2026-12-30 |  |
| Office of Alumni Affairs and Alumni Association | Complete, front not verified | 2 | 39 | By type and campus | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| Onyx Theater | Complete, front not verified | 1 | 4 | By type and campus | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| Pilcher Building | Complete, front not verified | 2 | 27 | By type and campus | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| Prillaman Health Sciences | Complete | 5 | 408 | Read off photographs | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| Public Safety Building | Exterior visually reviewed |  |  | By type and campus | Seen from the ground 2026-12-30 |  |
| School of Conflict Management | Exterior visually reviewed |  |  | By type and campus | Seen from the ground 2026-12-30 |  |
| Science Building | Complete | 5 | 294 | Read off photographs | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| Science Laboratory | Complete | 5 | 147 | Read off photographs | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| Siegel Student Recreation & Activities Center | Complete | 1 | 56 | Read off photographs | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| Social Sciences Building | Complete | 5 | 248 | Read off photographs | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| Technology Annex | Exterior visually reviewed |  |  | By type and campus | Seen from the ground 2026-12-30 |  |
| Technology Services | Exterior visually reviewed |  |  | By type and campus | Seen from the ground 2026-12-30 |  |
| The Commons Dining Hall | Complete | 2 | 69 | Read off photographs | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| The Summit | Complete | 4 | 398 | Read off photographs | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| The Summit II | Complete | 5 | 337 | Read off photographs | Compared with photographs 2026-12-31 | Main room seen 2026-12-30 |
| University Hall | Complete, front not verified | 2 | 30 | By type and campus | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| University Village Deck Hall | Complete | 4 | 290 | Read off photographs | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| University Village East | Complete | 5 | 637 | Read off photographs | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| University Village Gate Hall | Complete | 4 | 120 | Read off photographs | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| University Village North | Complete | 5 | 598 | Read off photographs | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| University Village South | Complete | 5 | 621 | Read off photographs | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| University Village Suites | Exterior visually reviewed |  |  | Read off photographs | Seen from the ground 2026-12-30 |  |
| University Village West | Complete | 5 | 726 | Read off photographs | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| Visual Arts Building | Complete | 3 | 87 | Read off photographs | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| Wellstar Student Health Services Clinic | Complete, front not verified | 2 | 24 | By type and campus | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| West Parking Deck | Exterior visually reviewed |  |  | By type and campus | Seen from the ground 2026-12-30 |  |
| Willingham Hall | Complete, front not verified | 2 | 28 | By type and campus | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| Wilson Building | Complete, front not verified | 1 | 5 | By type and campus | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| Zuckerman Museum of Art | Complete, front not verified | 1 | 19 | From published text | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |

## Marietta Campus

56 named buildings. All have verified geography and a modelled exterior; 56 exteriors have been reviewed by eye. 46 can be entered; 46 interiors have been reviewed by eye.

| Building | Status | Storeys inside | Rooms | Front | Exterior seen | Interior seen |
| --- | --- | --- | --- | --- | --- | --- |
| Academic Building | Complete | 3 | 119 | Read off photographs | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| Administration Building | Complete, front not verified | 1 | 43 | By type and campus | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| Architecture Building | Complete | 3 | 141 | Read off photographs | Compared with photographs 2026-12-31 | Main room seen 2026-12-30 |
| Atrium Building | Complete | 3 | 174 | Read off photographs | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| Baptist Union Center | Exterior visually reviewed |  |  | By type and campus | Seen from the ground 2026-12-30 |  |
| Civil and Environmental Engineering | Complete, front not verified | 1 | 20 | By type and campus | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| Civil Engineering Soils Lab | Exterior visually reviewed |  |  | By type and campus | Seen from the ground 2026-12-30 |  |
| Commons 100 | Complete | 3 | 74 | Read off photographs | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| Commons 200 | Complete | 3 | 75 | Read off photographs | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| Commons 300 | Complete | 3 | 68 | Read off photographs | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| Commons 400 | Complete | 3 | 49 | Read off photographs | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| Commons 500 | Complete | 3 | 106 | Read off photographs | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| Commons 600 | Complete | 3 | 94 | Read off photographs | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| Community Center | Complete, front not verified | 1 | 5 | By type and campus | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| Courtyard 1000 | Complete | 4 | 386 | Read off photographs | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| Courtyard 2000 | Complete | 4 | 263 | Read off photographs | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| Courtyard 3000 | Complete | 4 | 269 | Read off photographs | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| Crawford Lab Building | Complete | 2 | 47 | Read off photographs | Compared with photographs 2026-12-31 | Main room seen 2026-12-30 |
| Design I Building | Complete | 2 | 46 | Read off photographs | Compared with photographs 2026-12-31 | Main room seen 2026-12-30 |
| Design II Building | Complete | 3 | 92 | Read off photographs | Compared with photographs 2026-12-31 | Main room seen 2026-12-30 |
| Design Link | Exterior visually reviewed |  |  | Read off photographs | Compared with photographs 2026-12-31 |  |
| Engineering Hornet Hub | Complete | 1 | 19 | Read off photographs | Compared with photographs 2026-12-31 | Main room seen 2026-12-30 |
| Engineering Technology Center | Complete | 4 | 194 | Read off photographs | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| Event Center | Complete, front not verified | 1 | 6 | By type and campus | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| Grounds Storage Building | Exterior visually reviewed |  |  | By type and campus | Seen from the ground 2026-12-30 |  |
| Heatherington Engineering Lab | Complete, front not verified | 2 | 40 | By type and campus | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| Hornet Village 1 | Complete | 4 | 244 | Read off photographs | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| Hornet Village 2 | Complete | 4 | 278 | Read off photographs | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| Housing Center | Complete, front not verified | 1 | 13 | By type and campus | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| Howell Residence Hall | Complete | 4 | 197 | Read off photographs | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| Joe Mack Wilson Student Center | Complete | 2 | 113 | Read off photographs | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| Lawrence V. Johnson Library | Complete | 3 | 95 | Read off photographs | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| Library Rotunda | Exterior visually reviewed |  |  | By type and campus | Seen from the ground 2026-12-30 |  |
| Mathematics Building | Complete | 2 | 50 | Read off photographs | Compared with photographs 2026-12-31 | Main room seen 2026-12-30 |
| Norton Residence Hall | Complete, front not verified | 4 | 217 | Drawn for this building, front invented | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| P60 Parking Deck | Exterior visually reviewed |  |  | By type and campus | Seen from the ground 2026-12-30 |  |
| Pump House | Exterior visually reviewed |  |  | By type and campus | Seen from the ground 2026-12-30 |  |
| Recreation and Wellness Center | Complete | 1 | 14 | Read off photographs | Compared with photographs 2026-12-31 | Main room seen 2026-12-30 |
| Resident Community Center | Exterior visually reviewed |  |  | By type and campus | Seen from the ground 2026-12-30 |  |
| Robin and Doug Shore Innovation Center | Complete | 2 | 162 | Read off photographs | Compared with photographs 2026-12-31 | Main room seen 2026-12-30 |
| Science Lab Annex | Complete | 2 | 15 | Read off photographs | Compared with photographs 2026-12-31 | Main room seen 2026-12-30 |
| Stingers Dining Hall | Complete | 2 | 22 | Read off photographs | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| Student Competition Team Building | Complete, front not verified | 1 | 14 | By type and campus | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| University Columns 1 | Complete | 2 | 13 | Read off photographs | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| University Columns 2 | Complete | 2 | 15 | Read off photographs | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| University Columns 3 | Complete | 2 | 13 | Read off photographs | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| University Columns 4 | Complete | 2 | 15 | Read off photographs | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| University Columns 5 | Complete | 2 | 15 | Read off photographs | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| University Columns 6 | Complete | 2 | 14 | Read off photographs | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| University Columns 7 | Complete | 2 | 14 | Read off photographs | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| University Columns 8 | Complete | 2 | 17 | Read off photographs | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| University Columns 9 | Complete | 2 | 16 | Read off photographs | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| University Columns 10 | Complete | 2 | 16 | Read off photographs | Seen from the ground 2026-12-30 | Main room seen 2026-12-30 |
| University Columns Activity Center | Exterior visually reviewed |  |  | By type and campus | Seen from the ground 2026-12-30 |  |
| W. Claire Harris Textile Center | Complete | 2 | 68 | Read off photographs | Compared with photographs 2026-12-31 | Main room seen 2026-12-30 |
| Wilder Communications Center | Exterior visually reviewed |  |  | By type and campus | Seen from the ground 2026-12-30 |  |

## What the designed fronts are based on

Photographs were only looked at. None is copied into the game or its files. [REFERENCES.md](REFERENCES.md) lists every source with its date and rights. Anything not named here is our own guess.

| Building | Evidence | Based on |
| --- | --- | --- |
| Austin Residence Complex 100 | Read off photographs | Red brick below, siding in beige, pale green, and ochre above, white balconies, dark roofs with dormers. Photographs on kennesaw.edu, looked at and not copied, one side of the group |
| Austin Residence Complex 200 | Read off photographs | Red brick below, siding in beige, pale green, and ochre above, white balconies, dark roofs with dormers. Photographs on kennesaw.edu, looked at and not copied, one side of the group |
| Austin Residence Complex 300 | Read off photographs | Red brick below, siding in beige, pale green, and ochre above, white balconies, dark roofs with dormers. Photographs on kennesaw.edu, looked at and not copied, one side of the group |
| Austin Residence Complex 400 | Read off photographs | Red brick below, siding in beige, pale green, and ochre above, white balconies, dark roofs with dormers. Photographs on kennesaw.edu, looked at and not copied, one side of the group |
| Austin Residence Complex 500 | Read off photographs | Red brick below, siding in beige, pale green, and ochre above, white balconies, dark roofs with dormers. Photographs on kennesaw.edu, looked at and not copied, one side of the group |
| Austin Residence Complex 600 | Read off photographs | Red brick below, siding in beige, pale green, and ochre above, white balconies, dark roofs with dormers. Photographs on kennesaw.edu, looked at and not copied, one side of the group |
| Austin Residence Complex 700 | Read off photographs | Red brick below, siding in beige, pale green, and ochre above, white balconies, dark roofs with dormers. Photographs on kennesaw.edu, looked at and not copied, one side of the group |
| Austin Residence Complex 800 | Read off photographs | Red brick below, siding in beige, pale green, and ochre above, white balconies, dark roofs with dormers. Photographs on kennesaw.edu, looked at and not copied, one side of the group |
| Austin Residence Complex 900 | Read off photographs | Red brick below, siding in beige, pale green, and ochre above, white balconies, dark roofs with dormers. Photographs on kennesaw.edu, looked at and not copied, one side of the group |
| Austin Residence Complex 1000 | Read off photographs | Red brick below, siding in beige, pale green, and ochre above, white balconies, dark roofs with dormers. Photographs on kennesaw.edu, looked at and not copied, one side of the group |
| Austin Residence Complex 1100 | Read off photographs | Red brick below, siding in beige, pale green, and ochre above, white balconies, dark roofs with dormers. Photographs on kennesaw.edu, looked at and not copied, one side of the group |
| Austin Residence Complex 1200 | Read off photographs | Red brick below, siding in beige, pale green, and ochre above, white balconies, dark roofs with dormers. Photographs on kennesaw.edu, looked at and not copied, one side of the group |
| Austin Residence Complex 1300 | Read off photographs | Red brick below, siding in beige, pale green, and ochre above, white balconies, dark roofs with dormers. Photographs on kennesaw.edu, looked at and not copied, one side of the group |
| Austin Residence Complex 1400 | Read off photographs | Red brick below, siding in beige, pale green, and ochre above, white balconies, dark roofs with dormers. Photographs on kennesaw.edu, looked at and not copied, one side of the group |
| Austin Residence Complex Town Hall | Read off photographs | White boards, arched windows either side of double doors, a clock in the gable, and a square steeple with a dark cap. Photographs on kennesaw.edu, looked at and not copied, the front only |
| Bagwell Education Building | Read off photographs | Round front of silver metal and glass with rows of metal sunshades, tan brick wings with paired windows. Photographs on kennesaw.edu, looked at and not copied |
| Bailey Performance Center | Read off photographs | Almost windowless walls of patterned golden panels, a small doorway, and a plain pale stage house rising behind. Photographs on kennesaw.edu, looked at and not copied, one side by night, so the daylight colour is our reading |
| Burruss Building | Read off photographs | Tan brick with two cream bands, a long front wing with rounded ends and slits of glass, a stepped block behind, and a glazed hall under a barrel roof between them. Photographs on kennesaw.edu, looked at and not copied |
| Carmichael Student Center | Read off photographs | Low tan walls with cream bands, a gate of cream columns and grey steel arches, a round tower, a barrel roof. Photographs on Wikimedia Commons (CC BY 3.0, CC BY-SA 4.0) |
| Center for Excellence in Teaching & Learning (CETL) | Read off photographs | One storey of tan boards and brick, white windows, long grey gabled roofs. Photographs on kennesaw.edu, looked at and not copied, the front |
| Central Parking Deck | Read off photographs | Tan-orange brick parapets with cream bands and long open slots, brick stair towers with small square windows, and one white stair tower with a grid of openings. Photographs on kennesaw.edu, looked at and not copied |
| Clendenin Building | Read off photographs | Red-orange brick of three storeys, a tall white volume with a few small square windows over the door, a glass corner beside it, and a strip of window high in the brick. Photographs on kennesaw.edu, looked at and not copied, the entrance side |
| Convocation Center | Read off photographs | Broad plain walls of orange-tan brick with upright joints, a tall prow of green glass with a stone pier at the door, a strip of high windows, and a pale roof that sails over the entrance. Photographs on kennesaw.edu, looked at and not copied, the entrance corner only |
| Digital Learning Innovations | Read off photographs | One storey of tan boards, windows in pairs, and a wide brown hipped roof. Photographs on kennesaw.edu, looked at and not copied, one side |
| English Building | From published text | Brick with many windows. Clio walking tour |
| Horace W. Sturgis Library | Read off photographs | Plain tan brick with long strips of window and a glazed corner. Seen in one photograph believed to show it. Photographs on Wikimedia Commons (CC BY 3.0, CC BY-SA 4.0) |
| Kennesaw Hall | Read off photographs | Sand-coloured tower with open corners on the top floor under a dark barrel roof, long tan brick wings with a strip of glass on top, a low round pavilion of glass. Photographs on kennesaw.edu, looked at and not copied |
| KSU Place 1 | Read off photographs | Beige siding, white windows, dark stair openings, hipped taupe roofs. Photographs on kennesaw.edu, looked at and not copied, from the air |
| KSU Place 2 | Read off photographs | Beige siding, white windows, dark stair openings, hipped taupe roofs. Photographs on kennesaw.edu, looked at and not copied, from the air |
| KSU Place 3 | Read off photographs | Beige siding, white windows, dark stair openings, hipped taupe roofs. Photographs on kennesaw.edu, looked at and not copied, from the air |
| KSU Place 4 | Read off photographs | Beige siding, white windows, dark stair openings, hipped taupe roofs. Photographs on kennesaw.edu, looked at and not copied, from the air |
| KSU Place 5 | Read off photographs | Beige siding, white windows, dark stair openings, hipped taupe roofs. Photographs on kennesaw.edu, looked at and not copied, from the air |
| KSU Place 6 | Read off photographs | Beige siding, white windows, dark stair openings, hipped taupe roofs. Photographs on kennesaw.edu, looked at and not copied, from the air |
| KSU Place 7 | Read off photographs | Beige siding, white windows, dark stair openings, hipped taupe roofs. Photographs on kennesaw.edu, looked at and not copied, from the air |
| KSU Place 8 | Read off photographs | Beige siding, white windows, dark stair openings, hipped taupe roofs. Photographs on kennesaw.edu, looked at and not copied, from the air |
| KSU Place 9 | Read off photographs | Beige siding, white windows, dark stair openings, hipped taupe roofs. Photographs on kennesaw.edu, looked at and not copied, from the air |
| KSU Place 10 | Read off photographs | Beige siding, white windows, dark stair openings, hipped taupe roofs. Photographs on kennesaw.edu, looked at and not copied, from the air |
| KSU Place 11 | Read off photographs | Beige siding, white windows, dark stair openings, hipped taupe roofs. Photographs on kennesaw.edu, looked at and not copied, from the air |
| Legacy Gazebo | Read off photographs | Eight-sided timber shelter with a shingle roof in two tiers, on brick paving. Photographs on kennesaw.edu, looked at and not copied |
| Mathematics & Statistics Building | Read off photographs | Tan brick, three storeys of glass in a silver frame at the entrance beside a plain brick block, under one long flat canopy. Photographs on kennesaw.edu, looked at and not copied, the entrance |
| Mickey Dunn Stadium Grandstand | Read off photographs | Rows of metal seats on both sides of home plate under long pale metal roofs on posts. Photographs on kennesaw.edu, looked at and not copied, from the air |
| Morgan and Bailey Academic Learning Center | Read off photographs | Golden brick over a dark recessed base, narrow slots of window that shift from floor to floor, a glass corner on the roof, a dark block beside the door. Photographs on kennesaw.edu, looked at and not copied |
| Prillaman Health Sciences | Read off photographs | Orange-tan brick hall, a curved glass end with metal sunshades, and a brick box on columns with a strip of glass under a deep flat roof. Photographs on kennesaw.edu, looked at and not copied |
| Science Building | Read off photographs | Rose-tan panelled walls with thin joints, broad groups of window with pale bands between the floors, few openings below, a stack of curved pale canopies over the entrance in the inner corner. Photographs on kennesaw.edu, looked at and not copied, one side of the building |
| Science Laboratory | Read off photographs | Tan brick with cream bands, tall windows in twos, and a wall of glass behind rows of metal blades beside the pond court. Photographs on kennesaw.edu, looked at and not copied, the court side only |
| Siegel Student Recreation & Activities Center | Read off photographs | Tan brick piers with glass between them under a row of tilted roofs. Photographs on Wikimedia Commons (CC BY 3.0, CC BY-SA 4.0), seen from a distance |
| Social Sciences Building | Read off photographs | Red-brown brick on a tan base, pairs of small square windows, a long box window with a pale frame on the third floor, a tall glazed stair at the corner under a thin roof. Photographs on kennesaw.edu, looked at and not copied |
| The Commons Dining Hall | Read off photographs | Round cream entrance with tall columns and a wide curved eave under a steel ring, tan-rose brick walls on a stone base. Photographs on kennesaw.edu, looked at and not copied. Terraces from the builder's project page |
| The Summit | Read off photographs | Dark tan brick over a glass ground floor, white metal panels framing big windows at the end. Photographs on kennesaw.edu, looked at and not copied |
| The Summit II | Read off photographs | Four storeys of tan-orange textured brick with deep white window surrounds in a strict grid, on a glass ground floor with white round columns, in two wings around a court. Photographs on kennesaw.edu, looked at and not copied |
| University Village Deck Hall | Read off photographs | Golden brick below, cream walls with white cornices above, long brown roofs. Photographs on kennesaw.edu, looked at and not copied, seen from one side of the group |
| University Village East | Read off photographs | Golden brick below, cream walls with white cornices above, long brown roofs. Photographs on kennesaw.edu, looked at and not copied, seen from one side of the group |
| University Village Gate Hall | Read off photographs | Dark red brick for two storeys, cream above, brown roofs. Photographs on kennesaw.edu, looked at and not copied. Which blocks of the village are the suites is our reading |
| University Village North | Read off photographs | Golden brick below, cream walls with white cornices above, long brown roofs. Photographs on kennesaw.edu, looked at and not copied, seen from one side of the group |
| University Village South | Read off photographs | Dark red brick for two storeys, cream above, brown roofs. Photographs on kennesaw.edu, looked at and not copied. Which blocks of the village are the suites is our reading |
| University Village Suites | Read off photographs | Golden brick below, cream walls with white cornices above, long brown roofs. Photographs on kennesaw.edu, looked at and not copied, seen from one side of the group |
| University Village West | Read off photographs | Golden brick below, cream walls with white cornices above, long brown roofs. Photographs on kennesaw.edu, looked at and not copied, seen from one side of the group |
| Visual Arts Building | Read off photographs | Grey split-faced block, green-tinted glass from ground to roof in a pale grid beside the door, and a porch on dark steel posts. Photographs on kennesaw.edu, looked at and not copied, the entrance only |
| Zuckerman Museum of Art | From published text | Black block below, white metal panels above, a glass corner at the entrance. Architect Magazine |
| Academic Building | Read off photographs | Orange-red brick with upright brick bands, low at the door and taller behind, small dark windows, and a canopy of white steel struts on two round columns. Photographs on kennesaw.edu, looked at and not copied, the entrance only |
| Architecture Building | Read off photographs | A long wing with ribbons of blue-green glass between white slabs, and at its end a taller box of the same glass in a white frame with a row of white concrete fins round the corner. Photographs on kennesaw.edu, looked at and not copied, the street side |
| Atrium Building | Read off photographs | Rose brick with cream bands, wide windows in groups, and square towers either side of the entrance whose tops stand open to the sky. Photographs on kennesaw.edu, looked at and not copied |
| Commons 100 | Read off photographs | Golden-orange brick of three storeys on a darker base, white windows in threes, cream balconies, low dark roof. Photographs on kennesaw.edu, looked at and not copied, one block of the group |
| Commons 200 | Read off photographs | Golden-orange brick of three storeys on a darker base, white windows in threes, cream balconies, low dark roof. Photographs on kennesaw.edu, looked at and not copied, one block of the group |
| Commons 300 | Read off photographs | Golden-orange brick of three storeys on a darker base, white windows in threes, cream balconies, low dark roof. Photographs on kennesaw.edu, looked at and not copied, one block of the group |
| Commons 400 | Read off photographs | Golden-orange brick of three storeys on a darker base, white windows in threes, cream balconies, low dark roof. Photographs on kennesaw.edu, looked at and not copied, one block of the group |
| Commons 500 | Read off photographs | Golden-orange brick of three storeys on a darker base, white windows in threes, cream balconies, low dark roof. Photographs on kennesaw.edu, looked at and not copied, one block of the group |
| Commons 600 | Read off photographs | Golden-orange brick of three storeys on a darker base, white windows in threes, cream balconies, low dark roof. Photographs on kennesaw.edu, looked at and not copied, one block of the group |
| Courtyard 1000 | Read off photographs | Red brick for two storeys, light orange brick above, white balconies, long hipped roofs. Photographs on kennesaw.edu, looked at and not copied, one block of the group |
| Courtyard 2000 | Read off photographs | Red brick for two storeys, light orange brick above, white balconies, long hipped roofs. Photographs on kennesaw.edu, looked at and not copied, one block of the group |
| Courtyard 3000 | Read off photographs | Red brick for two storeys, light orange brick above, white balconies, long hipped roofs. Photographs on kennesaw.edu, looked at and not copied, one block of the group |
| Crawford Lab Building | Read off photographs | White concrete frame of two storeys: brown brick at the ends and white pierced blocks along the sides upstairs, glass and tan panels set back below, a flat white canopy at the door. Photographs on kennesaw.edu, looked at and not copied |
| Design I Building | Read off photographs | A long box on columns: a white frame, one wide window over a strip of brick, brick end walls, and an open passage below. Photographs on kennesaw.edu, looked at and not copied, the east end |
| Design II Building | Read off photographs | Big panes in a white frame between boxes of pierced red-brown brick, on a hillside with concrete stairs. Photographs on kennesaw.edu, looked at and not copied, the west end. Which bays are pierced is our reading |
| Design Link | Read off photographs | Large panes in a white steel frame under a thin white roof. Photographs on kennesaw.edu, looked at and not copied, one corner |
| Engineering Hornet Hub | Read off photographs | One storey: dark purple-brown brick with small windows, charcoal metal above, and a raised end with a strip of glass under a slanting roof. Photographs on kennesaw.edu, looked at and not copied, two sides |
| Engineering Technology Center | Read off photographs | Two storeys of glass in a white frame, resting on a base of dark brick that steps down the slope. Photographs on kennesaw.edu, looked at and not copied |
| Hornet Village 1 | Read off photographs | Dark red brick with grey-brown panels between, white window frames in groups, thin roof edges. Photographs on kennesaw.edu, looked at and not copied |
| Hornet Village 2 | Read off photographs | Dark red brick with grey-brown panels between, white window frames in groups, thin roof edges. Photographs on kennesaw.edu, looked at and not copied |
| Howell Residence Hall | Read off photographs | Cream concrete frame of four storeys with brown strips, wide windows, and pierced screens beside the door. Photographs on kennesaw.edu, looked at and not copied |
| Joe Mack Wilson Student Center | Read off photographs | Low red brick, a wide entrance porch under a curved gable of white ribbed metal, green-tinted windows. Photographs on kennesaw.edu, looked at and not copied |
| Lawrence V. Johnson Library | Read off photographs | Large plain walls of red brick and a dark recessed entrance under a white beam. Photographs on kennesaw.edu, looked at and not copied, the entrance only. The long curved wall is ours |
| Mathematics Building | Read off photographs | White pierced blocks across the upper storey, glass set back behind white columns below. Photographs on kennesaw.edu, looked at and not copied, the entrance side |
| Norton Residence Hall | Drawn for this building, front invented | Drawn like Howell Hall next to it, which was photographed |
| Recreation and Wellness Center | Read off photographs | Low red-brown brick with courses of cream block, a parapet that steps up, a glazed porch at the door, and a wide curved metal roof behind. Photographs on kennesaw.edu, looked at and not copied, the entrance side |
| Robin and Doug Shore Innovation Center | Read off photographs | A tall frame of pierced terracotta brick around a corner of glass, a dark flat canopy at the doors, plain brick and cream blocks behind. Photographs on kennesaw.edu, looked at and not copied, the entrance corner. Which corner of the map it is, is our reading |
| Science Lab Annex | Read off photographs | A plain white box raised over a glass ground floor between two tall piers of red-brown brick, with glass beside them. Photographs on kennesaw.edu, looked at and not copied, the south side |
| Stingers Dining Hall | Read off photographs | Red brick corner tower with a glass corner under a white roof that sweeps up, long low windows beside it. Photographs on kennesaw.edu, looked at and not copied. The curved dining room follows the footprint |
| University Columns 1 | Read off photographs | Red brick houses with white gables and white columns at the doors. Photographs on kennesaw.edu, looked at and not copied, two houses of the group |
| University Columns 2 | Read off photographs | Red brick houses with white gables and white columns at the doors. Photographs on kennesaw.edu, looked at and not copied, two houses of the group |
| University Columns 3 | Read off photographs | Red brick houses with white gables and white columns at the doors. Photographs on kennesaw.edu, looked at and not copied, two houses of the group |
| University Columns 4 | Read off photographs | Red brick houses with white gables and white columns at the doors. Photographs on kennesaw.edu, looked at and not copied, two houses of the group |
| University Columns 5 | Read off photographs | Red brick houses with white gables and white columns at the doors. Photographs on kennesaw.edu, looked at and not copied, two houses of the group |
| University Columns 6 | Read off photographs | Red brick houses with white gables and white columns at the doors. Photographs on kennesaw.edu, looked at and not copied, two houses of the group |
| University Columns 7 | Read off photographs | Red brick houses with white gables and white columns at the doors. Photographs on kennesaw.edu, looked at and not copied, two houses of the group |
| University Columns 8 | Read off photographs | Red brick houses with white gables and white columns at the doors. Photographs on kennesaw.edu, looked at and not copied, two houses of the group |
| University Columns 9 | Read off photographs | Red brick houses with white gables and white columns at the doors. Photographs on kennesaw.edu, looked at and not copied, two houses of the group |
| University Columns 10 | Read off photographs | Red brick houses with white gables and white columns at the doors. Photographs on kennesaw.edu, looked at and not copied, two houses of the group |
| W. Claire Harris Textile Center | Read off photographs | A curved wall of pale glazed block on a brick base, and a long metal roof that climbs to an open brick tower at the south end. Photographs on kennesaw.edu, looked at and not copied, the corner by the road |

## Not in the game

KSU Center, the Sports and Entertainment Park with Fifth Third Stadium, Town Point, Chastain Pointe, and Paulding are separate sites outside the two campus maps. [OTHER_SITES.md](OTHER_SITES.md) says what adding them would take.

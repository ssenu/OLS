# 한국 지도 자료 만들기

최종 자료는 초안 `../index.html`의 `MAP`에 들어 있다. 지도를 다시 만들 때만 이 스크립트가 필요하다.

1. 빈 폴더(저장소 밖)를 하나 만든다. 아래에서 `폴더`라고 쓴다.
2. `tiles-1.txt`와 `tiles-2.txt`의 각 줄은 `주소 저장할이름`이다. 받아서 `폴더/t`, `폴더/k`에 둔다(326개, 약 17MB). OpenFreeMap은 날짜가 붙은 옛 자료를 계속 두지 않을 수 있다. 없으면 `https://tiles.openfreemap.org/planet`에 나오는 최신 주소로 바꾼다.
3. Natural Earth의 1:10m "Admin 1 – States, Provinces" GeoJSON을 `폴더/ne1.geojson`으로 둔다.
4. `node build.mjs 폴더`를 돌린 다음 `node build-kr.mjs 폴더`를 돌린다. 결과는 `폴더/kr.json`이고 `names`와 `soft`만 쓴다(`hard`는 고르지 않은 모양이다).

2026-12-30에 같은 자료로 다시 돌려서 초안과 똑같은 결과가 나오는 것을 확인했다.

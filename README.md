# OLS (Our Love Story)

두 사람의 데이트를 기록하는 블로그예요. 글과 사진에 그날의 장소와 날씨를 함께 남기고, 다녀온 날과 곳이 첫 화면의 달력과 지도에 쌓여요. 사진 말고는 흰색과 검은색뿐이에요. 누구나 읽을 수 있고, 쓰는 것은 정해 둔 두 계정만 할 수 있어요.

![왼쪽에 큰 OLS와 한 해의 달력, 오른쪽에 글 목록이 있는 첫 화면. 글과 사진은 모두 지어낸 예시예요.](docs/screenshot.jpg)

## 할 수 있는 것

- **첫 화면**: 달력에는 글이 있는 날이 그날의 날씨 표시로 찍혀요. 단추 하나로 우리나라 지도로 바꾸고, 핀을 누르면 그 글로 가요. OLS의 O는 고른 글의 날씨예요.
- **글**: 가운데 한 줄로 읽어요.
- **글쓰기**: 글 화면과 같은 모양의 자리에 바로 써요. 폰에서도 PC에서도 글과 사진 조각을 쌓아요. 장소를 찾아 고르면 그날의 날씨는 저절로 채워져요.
- **노래**: 지금은 꺼 두었어요. `.env`에 `MUSIC=true`를 적고 다시 켜면, 글마다 유튜브 링크로 노래와 들려줄 구간을 정할 수 있어요. 글을 열면 노래가 서서히 커지고, 닫으면 서서히 작아져요. 껐다 켜도 저장한 노래는 그대로예요.
- **사진**: JPEG, PNG, WebP, HEIC를 올릴 수 있어요. 촬영 위치 같은 숨은 정보는 지우고 저장해요. **긴 쪽 2560px로 줄여서 저장하고 원본은 보관하지 않으니, 원본은 따로 간직해 주세요.** 사진을 넣고 30일이 지나도록 글을 올리지 않으면 그 사진은 서버에서 지워져요. 그보다 오래 쓰던 글에는 사진을 다시 넣어야 해요.
- **관리**: 게시판을 만들고 순서와 지도 표시를 바꾸고, 첫 화면의 소개 글을 고쳐요. 지도 표시를 끈 게시판의 글은 장소의 이름만 보이고 정확한 위치는 나가지 않아요.

## 내 컴퓨터에서 켜기

Node.js 26 이상이 필요해요.

```sh
npm ci
cp .env.example .env
```

`.env`를 열어 두 계정의 아이디와 비밀번호, `SITE_URL=http://localhost:3000`을 적어요. `SESSION_SECRET`에는 이 명령으로 만든 값을 넣어요.

```sh
node -e "console.log(crypto.randomBytes(32).toString('hex'))"
```

그다음 켜고 http://localhost:3000 을 열어요. 끌 때는 Ctrl+C를 눌러요.

```sh
# 고치면서 볼 때
npm run dev
```

```sh
# 빌드해서 쓸 때
npm run build
npm start
```

- Windows PowerShell이 "스크립트를 실행할 수 없다"며 `npm`을 막으면 `npm.cmd`라고 적어요. (`npx`는 `npx.cmd`)
- 빠지거나 잘못된 설정이 있으면 까닭을 알려 주고 켜지지 않아요.
- `SITE_URL`은 브라우저에 치는 주소와 똑같아야 해요. `http`와 `https`, `localhost`와 `127.0.0.1`도 서로 다른 주소예요. 다르면 로그인도 저장도 모두 거절돼요.
- 폰을 잃어버렸으면 `.env`에서 그 계정의 비밀번호를 바꾸고 서버를 다시 켜요. 그 계정으로 로그인해 둔 기기는 모두 로그아웃되고, 다른 계정은 그대로예요.
- 비밀번호를 다섯 번 틀리면 15분 동안 로그인할 수 없어요. `TRUST_CLOUDFLARE_IP`를 비워 두면 모두를 한 사람으로 세서, 누구든 일부러 틀려 두 사람 모두 막을 수 있어요. 인터넷에 올린 사이트가 Cloudflare를 거쳐서만 열리고 아무도 돌아서 들어올 수 없으면 꼭 `true`로 적어요.
- `npm start`가 `"next start" does not work with "output: standalone"`이라고 알려도 이 컴퓨터에서 쓰는 데는 문제가 없어요.
- `.env`는 비밀번호가 든 파일이라 절대 커밋하지 않아요.

## 서버에 배포하기

Docker로 돌리고, 밖에서는 Cloudflare 터널로만 들어와요. 서버에 저장소를 받고 그 폴더에서 해요.

1. `.env.example`을 `.env`로 복사해서 채워요. `SITE_URL`은 `https://`로 시작하는 진짜 주소예요. 아래 설정대로면 사이트가 서버 안에서만 열리니 `TRUST_CLOUDFLARE_IP=true`로 적어요.
2. `mkdir -p data`로 글과 사진을 둘 폴더를 만들어요. 주인의 uid가 1000이어야 해요.
3. `docker compose up -d --build`로 켜요. 포트는 8011이고, `.env`에 `HOST_PORT`를 적으면 바뀌어요.
4. 터널에 `http://localhost:8011`을 이어요.

`http://`로 들어온 방문자는 `https://`로 넘어가요. Cloudflare가 보내는 `cf-visitor` 머리글을 보고 정해요.

새 코드를 올릴 때도 같아요. 글과 사진은 `data/`에 그대로 남아요.

```sh
git pull
docker compose up -d --build
```

## 시험

```sh
npm test                                  # 단위 시험
npm run typecheck
npx playwright install chromium webkit    # 처음 한 번
npm run e2e                               # 브라우저 시험 (PC와 폰)
```

브라우저 시험은 바깥 서비스 대신 가짜를 쓰고, 데이터도 `data/`가 아니라 `.e2e-data/`에 둬요.

## 백업과 되살리기

글과 사진은 모두 `data/` 폴더에 있어요. **`.env`에 `OLS_DATA_DIR`을 적었으면 그 폴더예요. 아래의 설명과 명령에 나오는 `data`도 모두 그 폴더로 바꿔 적어요.** 데이터베이스(`ols.db`와, 옆에 있으면 `ols.db-wal`, `ols.db-shm`)와 사진(`photos/`)은 한 벌이라서 늘 함께 백업하고 함께 되살려야 해요.

**백업**은 서버를 끄고 `data/`를 통째로 복사하면 돼요.

**서버를 켜 둔 채로 백업**할 때 `ols.db`를 그냥 복사하면 최근 글이 빠지거나 깨질 수 있어요. 할 때마다 그날의 날짜로 **새 폴더**를 만들고(같은 날 또 하면 뒤에 `-2`를 붙여요), 데이터베이스를 먼저, 사진을 나중에 담아요. 이 명령은 PowerShell이나 bash에서 써요. Windows의 명령 프롬프트(`cmd`)에는 `cp`가 없어서 **사진이 빠져요.** 거기서는 앞의 두 줄만 치고, 사진 폴더는 파일 탐색기로 백업 폴더 안에 복사해요.

```sh
mkdir backup-2026-12-30
node -e "new (require('node:sqlite').DatabaseSync)('data/ols.db', { readOnly: true }).prepare('VACUUM INTO ?').run('backup-2026-12-30/ols.db')"
cp -r data/photos backup-2026-12-30
cp -r data/leftover-photos backup-2026-12-30   # 이 폴더가 있을 때만
```

끝나면 백업 폴더를 열어 봐요. `ols.db`와 `photos` 폴더가 있고, `photos` 안의 파일 수가 `data/photos`와 같으면 다 담긴 거예요.

**되살리기**는 지금 있는 것을 지우지 않고 해요. 백업이 온전하지 않을 수도 있으니까요.

1. 서버를 끄고, 지금의 `data/`의 이름을 `data-old`로 바꿔요. 이미 있으면 `data-old-2`처럼 해요.
2. 백업한 폴더를 복사해서 `data`라는 이름으로 둬요. 옛 `data/` 위에 덮어쓰면 안 돼요.
3. 서버를 켜고 글과 사진이 다 있는지 살펴봐요. 새 글을 하나 써 보면 더 좋아요.
4. 다 있으면 그때 `data-old`를 지워요. 빠진 것이 있으면 서버를 끄고, 되살린 `data`를 다른 이름으로 바꾼 뒤 `data-old`를 `data`로 되돌리면 원래대로예요.

백업은 다른 디스크에도 옮겨 두세요. 계정과 비밀 값이 든 `.env`는 안전한 곳에 따로 보관해요.

`data/leftover-photos/`가 생길 수 있어요. 데이터베이스가 모르는 사진 파일을 지우지 않고 옮겨 두는 곳이에요. 사이트에는 보이지 않지만 저절로 비워지지도 않아요. 데이터베이스 없이 사진만 되살렸을 때의 사진이 여기 있을 수 있고, 지우려다 실패한 사진이 남아 있을 수도 있어요. 살펴보고 필요 없는 것은 직접 지워 주세요.

## 바깥 서비스

모두 키 없이 써요. 한 곳이 멈춰도 글은 읽을 수 있고, 장소와 날씨는 직접 정해서 쓸 수 있어요.

| 서비스 | 언제, 무엇이 가나요 | 조건 |
| --- | --- | --- |
| [OpenFreeMap](https://openfreemap.org/tos/) (지도) | 지도를 볼 때, 보는 사람의 브라우저가 보고 있는 곳의 지도 조각을 받아요 | 무료, 보증 없음, 출처 표시 |
| [Nominatim](https://operations.osmfoundation.org/policies/nominatim/) (장소 찾기) | 글쓴이가 장소를 찾을 때, 서버가 검색어와 사이트 주소를 보내요 | 초당 1회까지, 자동완성 금지, 출처 표시 |
| [Open-Meteo](https://open-meteo.com/en/terms) (날씨) | 글을 쓸 때, 서버가 장소의 대략적인 좌표(소수점 둘째 자리까지)와 날짜, 사이트 주소를 보내요 | 비상업용 무료, 하루 10,000회까지, 출처 표시(CC BY 4.0) |
| [YouTube](https://developers.google.com/youtube/terms/required-minimum-functionality) (노래) | `MUSIC`을 켰을 때만 써요. 첫 화면, 블로그, 글을 열면 조금 뒤에 브라우저가 플레이어를 받아요. 노래는 노래가 있는 글에서만 켜져요. 글을 쓸 때는 노래를 넣으면 플레이어를 받고, 서버가 영상의 제목을 물어봐요 | 플레이어는 200×200px 이상, 가리지 않기 |

## 출처

- 지도: [OpenFreeMap](https://openfreemap.org/) [© OpenMapTiles](https://openmaptiles.org/) Data from [OpenStreetMap](https://www.openstreetmap.org/copyright) (ODbL)
- 장소: © OpenStreetMap 기여자 (ODbL) · 날씨: [Open-Meteo](https://open-meteo.com/)
- 글꼴: [Pretendard](https://github.com/orioncactus/pretendard), [Outfit](https://github.com/Outfitio/Outfit-Fonts) (SIL Open Font License 1.1)

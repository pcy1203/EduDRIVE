# EduDRIVE — 파일 구조

edudrive-ext/
├── manifest.json
├── config.js                 # API 키 + 모든 튜닝 파라미터 (사용자가 편집)
├── background.js             # OpenAI 호출 (추출/분석) — 키는 여기서만
├── content.js                # 진입점: 모듈 로드 + 부트
├── panel.css                 # 패널/오버레이 스타일
├── modules/
│   ├── prompts.js            # 프롬프트 텍스트 로드 (prompts/*.txt를 가져옴)
│   ├── storage.js            # chrome.storage 영속화 + key 마이그레이션
│   ├── dom_adapter.js        # ChatGPT DOM 선택자 + 가로채기/주입/완료감지
│   ├── dependency_guard.js   # 규칙 기반 의존도 검사 (전송 전)
│   ├── analysis_engine.js    # 분석 호출 래퍼 + 점수 시계열 갱신
│   ├── state.js              # 세션 상태 (KC/DAG/점수/로그) 단일 소스
│   └── panel.js              # 패널 UI 렌더링 + 학생/교사 모드
└── prompts/
    ├── extract.txt           # 국면0: KC/DAG 추출
    ├── tutor_first.txt       # 국면1: 첫 전송 긴 주입
    ├── tutor_followup.txt    # 국면1: 이후 짧은 주입
    └── analyze.txt           # 분석 호출 system 메시지

# B 타입(현재): ChatGPT 유지 + 분석은 별도 OpenAI API
# A 타입(확장): dom_adapter + panel만 교체하면 오버레이 창 방식으로 전환 가능

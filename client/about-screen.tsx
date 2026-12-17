import { SettingsCard, SettingsRow, SettingsSection } from "@getpaseo/plugin/client/ui";

// Paseo shows only the manifest's English description in Settings → Plugins, so the Korean feature guide lives here.
const FEATURES: { title: string; rows: [string, string][] }[] = [
  {
    title: "승인 카드 (데스크톱)",
    rows: [
      ["언제 뜨나", "에이전트가 권한을 요청하면 창 오른쪽 아래, 입력창 위에 카드가 뜹니다. 응답하거나 카드에서 세션을 열 때까지 남아 있고, 최대 3장에 나머지는 개수로 표시됩니다."],
      ["셸 명령 요약", "셸 명령이면 Claude Haiku가 한 줄 요약을 보여줍니다. 빨간색은 승인 요청을 일으킨 부분입니다. Claude 설정(사용자·프로젝트)의 ask 규칙에 걸린 명령을 규칙과 함께 표시하고, 걸린 규칙이 없으면 Claude가 알려준 사유로 Haiku가 찾습니다."],
      ["단축키", "⌘⌥Y 허용 · ⌘⌥N 거부 · ⌘⌥G 세션 열기 (맨 위 카드의 첫 요청 기준, Windows·Linux는 Ctrl+Alt)"],
      ["질문", "질문 요청은 버튼이 없고, 카드 제목을 눌러 세션에서 답합니다."],
    ],
  },
  {
    title: "세션 현황 (데스크톱)",
    rows: [
      ["사이드바 '세션 현황' 행", "실행 중·입력 대기 세션 수를 보여줍니다. 마우스를 올리거나 누르면 최근 메시지 순 세션 목록이 뜨고, 고르면 그 세션이 열립니다. 끝난 세션은 개수로 접힙니다."],
      ["워크스페이스 배지", "사이드바 워크스페이스 행마다 세션 수(실행 중·입력 대기 포함)를 보여주고, 올리면 그 워크스페이스 세션 목록이 뜹니다. 사이드바 표시 메뉴에서 숨길 수 있습니다."],
      ["범위", "이 플러그인이 설치된 온라인 호스트 전부를 함께 보여줍니다. 휴대폰과 폭 768px 미만 창에서는 숨겨집니다."],
    ],
  },
  {
    title: "참조 검색 (휴대폰 포함)",
    rows: [
      ["'참조 검색' 알약", "채팅창 위 알약에서 워크스페이스 파일·폴더를 이름이나 경로로 찾습니다. 입력한 단어가 모두 들어간 것만, 폴더가 먼저 나옵니다. Enter나 클릭으로 경로를 입력창에 넣고, '열기'는 파일 탭으로 엽니다."],
      ["다른 세션 참조", "같은 호스트의 다른 세션도 제목으로 최대 5개 찾습니다. 고르면 [Paseo 세션 \"제목\" agentId=…]가 들어가 에이전트가 send_agent_prompt로 그 세션에 말을 걸 수 있습니다."],
      ["단축키", "기본 ⌘⇧O (데스크톱·웹). '채팅창 단축키' 탭에서 바꾸거나 끌 수 있습니다. 새 세션은 첫 메시지를 보낸 뒤에 알약이 생깁니다."],
    ],
  },
  {
    title: "세션 제목 자동화 (휴대폰 포함)",
    rows: [
      ["자동 제목", "턴이 끝나면(1·3번째, 이후 10턴마다) 대화를 읽고 세션 목적이 드러나는 제목으로 바꿉니다. 목적이 그대로면 제목을 유지하고, 손으로 바꾼 제목은 건드리지 않습니다."],
      ["다시 짓기", "/retitle 또는 Command Center '세션 제목 다시 짓기'로 지금 바로 다시 짓고, 그 세션의 자동 제목을 다시 켭니다."],
      ["설정", "'제목 자동화' 탭에서 제목을 지을 CLI(Claude Code·Codex), 모델, 참고할 대화 분량을 고릅니다."],
    ],
  },
  {
    title: "보내는 데이터",
    rows: [
      ["외부 전송", "셸 명령 요약은 명령 텍스트를, 제목 자동화는 사용자 메시지 일부(설정한 분량)를 데몬 머신의 Claude Code 또는 Codex CLI를 통해 보냅니다. 그 밖에는 Paseo 밖으로 보내지 않습니다."],
      ["필요 조건", "요약·제목은 데몬 머신에 Claude Code(또는 Codex) CLI가 로그인돼 있어야 합니다. 없으면 카드는 명령만 보여주고 제목은 바뀌지 않습니다."],
    ],
  },
];

export function AboutScreen() {
  return (
    <>
      {FEATURES.map(({ title, rows }) => (
        <SettingsSection key={title} title={title}>
          <SettingsCard>
            {rows.map(([label, hint]) => (
              <SettingsRow key={label} label={label} hint={hint} />
            ))}
          </SettingsCard>
        </SettingsSection>
      ))}
    </>
  );
}

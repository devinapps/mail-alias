// SPEC-4/R-11: thông báo cho người dùng của hub đang sự cố, reference ID nối sau "Mã tham chiếu: ".
export const HUB_UNREACHABLE_MESSAGE = 'Hộp thư tạm thời không truy cập được, đội vận hành đã được báo.';

export function hubUnreachableMessage(referenceId: string): string {
  return `${HUB_UNREACHABLE_MESSAGE} Mã tham chiếu: ${referenceId}`;
}

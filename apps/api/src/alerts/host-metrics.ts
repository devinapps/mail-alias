import { readFile } from 'node:fs/promises';

// DSN-1/RZ-100: nguồn số đo CPU và bộ nhớ (phần trăm, null khi không đọc được). Quy ước mục 8 của PLAN-5: /proc của host gắn
// chỉ đọc vào worker; đổi nguồn số đo ở đây mà không đổi bộ đếm của ResourceAlertCounter.
export interface HostMetrics {
  cpu(): Promise<number | null>;
  memory(): Promise<number | null>;
}

// Đường gắn /proc của host trong container worker (infra/compose/docker-compose.yml).
export const HOST_PROC_DIR = '/host/proc';

interface CpuSample {
  idle: number;
  total: number;
}

// Dòng `cpu` đầu của /proc/stat: user nice system idle iowait irq softirq steal ...; rảnh là idle + iowait.
function parseCpu(stat: string): CpuSample | null {
  const line = stat.split('\n').find((row) => row.startsWith('cpu '));
  if (!line) return null;
  const fields = line.trim().split(/\s+/).slice(1, 9).map(Number);
  if (fields.length < 4 || fields.some((n) => !Number.isFinite(n))) return null;
  return { idle: fields[3]! + (fields[4] ?? 0), total: fields.reduce((a, b) => a + b, 0) };
}

function meminfoKb(meminfo: string, key: string): number | null {
  const match = new RegExp(`^${key}:\\s+(\\d+)\\s+kB`, 'm').exec(meminfo);
  return match ? Number(match[1]) : null;
}

export class ProcHostMetrics implements HostMetrics {
  private previous: CpuSample | null = null;

  constructor(
    private readonly procDir: string = HOST_PROC_DIR,
    private readonly read: (path: string) => Promise<string> = (path) => readFile(path, 'utf8'),
  ) {}

  // Phần trăm thời gian không rảnh giữa lần đọc này và lần trước (cách nhau một phút); lần đầu chưa có số.
  async cpu(): Promise<number | null> {
    const sample = await this.read(`${this.procDir}/stat`).then(parseCpu, () => null);
    const previous = this.previous;
    this.previous = sample;
    if (!sample || !previous) return null;
    const total = sample.total - previous.total;
    if (total <= 0) return null;
    return (100 * (total - (sample.idle - previous.idle))) / total;
  }

  // Bộ nhớ đã dùng: 1 - MemAvailable / MemTotal.
  async memory(): Promise<number | null> {
    const meminfo = await this.read(`${this.procDir}/meminfo`).catch(() => null);
    if (meminfo === null) return null;
    const total = meminfoKb(meminfo, 'MemTotal');
    const available = meminfoKb(meminfo, 'MemAvailable');
    if (!total || available === null) return null;
    return 100 * (1 - available / total);
  }
}

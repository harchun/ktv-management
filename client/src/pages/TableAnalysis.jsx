import { useState, useEffect, useMemo, useRef } from 'react';
import { Typography, Space, Button, Card, Row, Col, Statistic, Table, Tag, DatePicker, Spin, Empty, Progress } from 'antd';
import {
  DownloadOutlined, TrophyOutlined, CrownOutlined, TeamOutlined,
  UserOutlined, DollarOutlined, BarChartOutlined
} from '@ant-design/icons';
import {
  ComposedChart, Bar, Line, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer,
  PieChart, Pie, Cell
} from 'recharts';
import * as XLSX from 'xlsx';
import dayjs from 'dayjs';
import api from '../utils/api';
import './TableAnalysis.css';

const { Title, Text } = Typography;
const fmt = (n) => Number(n || 0).toLocaleString('zh-TW');
const money = (n) => `NT$ ${fmt(n)}`;
// 公關粉 / 自訂青
const C_GOSSIP = '#e91e63';
const C_SELF = '#4ECDC4';

// ==================== Main Component ====================
export default function TableAnalysis() {
  const [range, setRange] = useState([dayjs(), dayjs()]);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const dateRangeRef = useRef(range);
  const fetchingRef = useRef(false);

  const fetchData = async (r) => {
    const rg = r || dateRangeRef.current;
    if (!rg || !rg[0] || !rg[1]) return;
    if (fetchingRef.current) return;
    fetchingRef.current = true;
    setLoading(true);
    try {
      const res = await api.get('/stats/gossip-self', {
        params: { start: rg[0].format('YYYY-MM-DD'), end: rg[1].format('YYYY-MM-DD') },
      });
      setData(res.data);
    } catch (e) {
      console.error('Failed to load gossip-self stats:', e);
    } finally {
      setLoading(false);
      fetchingRef.current = false;
    }
  };

  useEffect(() => {
    // Default to the most recent month that actually has data
    api.get('/stats/months')
      .then((res) => {
        const months = res.data || [];
        if (months.length > 0) {
          // default: last 6 months that have data (newest first)
          const win = months.slice(0, 6);
          const r = [dayjs(`${win[win.length - 1]}-01`), dayjs(`${win[0]}-31`).endOf('month')];
          dateRangeRef.current = r;
          setRange(r);
          fetchData(r);
        }
      })
      .catch(() => fetchData());
  }, []);

  const setQuick = (r) => {
    dateRangeRef.current = r;
    setRange(r);
    fetchData(r);
  };

  // ---------------- Excel ----------------
  const handleExcelExport = async () => {
    if (!data) return;
    const p = data.period;
    const wb = XLSX.utils.book_new();

    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([
      ['訂桌分析：幹部訂桌 × 自訂桌'],
      [`期間：${p.start} ~ ${p.end}`],
      [],
      ['類型', '桌數', '紀錄數', '業績', '總消費', '公關費用', '顧客數', '桌數佔比%'],
      ['幹部訂桌', Number(data.gossip.桌數), data.gossip.紀錄數, Number(data.gossip.業績), Number(data.gossip.總消費), Number(data.gossip.公關費用), data.gossip.顧客數, data.gossip.桌數佔比],
      ['自訂桌', Number(data.self.桌數), data.self.紀錄數, Number(data.self.業績), Number(data.self.總消費), '', data.self.顧客數, data.self.桌數佔比],
      [],
      ['幹部訂桌・公關小姐排行'],
      ['公關', '姓名/暱稱', '經紀人', '桌數', '業績', '業績/桌', '公關費用', '費用率%', '顧客數', '重複率%', '幹部數', '最後訂桌'],
      ...data.gossip_ranking.map((r) => [
        r.公關編號, r.姓名, r.經紀人 || '無', Number(r.桌數), Number(r.業績),
        Math.round(Number(r.業績) / (Number(r.桌數) || 1)), Number(r.公關費用),
        Number(r.業績) > 0 ? (Number(r.公關費用) / Number(r.業績) * 100).toFixed(1) : 0,
        Number(r.顧客數), (r.重複率 ?? 0).toFixed(1), Number(r.幹部數), r.最後訂桌,
      ]),
      [],
      ['自訂桌 依公關'],
      ['公關', '桌數', '業績', '總消費', '顧客數'],
      ...data.self_by_cadre.map((r) => [r.幹部, Number(r.桌數), Number(r.業績), Number(r.總消費), Number(r.顧客數)]),
      [],
      ['自訂桌 TOP 客戶'],
      ['客戶', '公關', '訪次', '業績'],
      ...data.self_top_customers.map((r) => [r.客戶名, r.幹部, Number(r.訪次), Number(r.業績)]),
    ]), '總覽');

    const exDelta = (r, key, isPct) => {
      if (r.月份 === currentMonth) return '進行中';
      const v = r[key];
      if (v === null || v === undefined) return '';
      if (v === 0) return '持平';
      return (v > 0 ? '▲ ' : '▼ ') + (isPct ? (v > 0 ? '+' : '') + v.toFixed(1) + '%' : String(Math.abs(v)));
    };
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([
      ['幹部訂桌・每月升降'],
      ['月份', '桌數', '桌數月增', '業績', '業績月增'],
      ...[...monthlyRows].reverse().map((r) => [
        r.月份 + (r.月份 === currentMonth ? '（進行中）' : ''), r.公關桌數, exDelta(r, '幹部桌數月增', false),
        r.公關業績, exDelta(r, '幹部業績月增率', true),
      ]),
      [],
      ['自訂桌・每月升降'],
      ['月份', '桌數', '桌數月增', '業績', '業績月增'],
      ...[...monthlyRows].reverse().map((r) => [
        r.月份 + (r.月份 === currentMonth ? '（進行中）' : ''), r.自訂桌數, exDelta(r, '自訂桌數月增', false),
        r.自訂業績, exDelta(r, '自訂業績月增率', true),
      ]),
    ]), '多月份比較');

    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([
      ['日期', '幹部桌數', '自訂桌數', '幹部業績', '自訂業績'],
      ...data.daily.map((d) => [d.日期, Number(d.公關桌數), Number(d.自訂桌數), Number(d.公關業績), Number(d.自訂業績)]),
    ]), '每日趨勢');

    // details (one row per table)
    let detailRows = [];
    try {
      const dr = await api.get('/stats/gossip-self-details', {
        params: { start: p.start, end: p.end },
      });
      detailRows = Array.isArray(dr.data) ? dr.data : [];
    } catch { detailRows = []; }
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([
      ['日期', '客戶名', '幹部', '類型', '公關', '經紀人', '總消費', '業績', '公關費用', '包廂費'],
      ...detailRows.map((r) => [
        r.日期, r.客戶名, r.幹部, r.類型, r.公關 || '', r.經紀人 || '',
        Number(r.總消費), Number(r.業績), Number(r.公關費用), Number(r.包廂費),
      ]),
    ]), '明細');

    const safe = `${p.start}~${p.end}`.replace(/[/\\:?*"<>|~]/g, '-');
    XLSX.writeFile(wb, `訂桌分析_幹部訂桌vs自訂桌_${safe}_${new Date().toISOString().slice(0, 10)}.xlsx`);
  };

  // ---------------- columns ----------------
  const rankCell = (i) => (
    i === 0 ? <CrownOutlined style={{ color: '#ffd700', fontSize: 18 }} />
      : i === 1 ? <TrophyOutlined style={{ color: '#c0c0c0', fontSize: 16 }} />
      : i === 2 ? <TrophyOutlined style={{ color: '#cd7f32', fontSize: 16 }} />
      : i + 1
  );

  const gossipCols = [
    { title: '排名', dataIndex: 'idx', width: 64, render: (_, __, i) => rankCell(i) },
    {
      title: '公關', dataIndex: '姓名',
      render: (v, r) => (
        <Space size={4}>
          <Text strong>{v}</Text>
          {r.暱稱 && r.暱稱 !== r.姓名 ? <Text type="secondary" style={{ fontSize: 12 }}>{r.暱稱}</Text> : null}
          <Tag color="magenta" style={{ marginLeft: 4 }}>{r.公關編號}</Tag>
        </Space>
      ),
    },
    { title: '經紀人', dataIndex: '經紀人', render: (v) => v || <Text type="secondary">無</Text> },
    { title: '桌數', dataIndex: '桌數', align: 'center', render: (v) => fmt(v) },
    { title: '業績', dataIndex: '業績', align: 'right', render: (v) => money(v) },
    { title: '業績/桌', dataIndex: '業績', align: 'right', render: (v, r) => money(Math.round(Number(v) / (Number(r.桌數) || 1))) },
    {
      title: '公關費用', dataIndex: '公關費用', align: 'right',
      render: (v, r) => {
        const rate = Number(r.業績) > 0 ? (Number(v) / Number(r.業績) * 100) : 0;
        return (
          <div>
            <div>{money(v)}</div>
            <Text type="secondary" style={{ fontSize: 11 }}>{rate.toFixed(1)}% 費用率</Text>
          </div>
        );
      },
    },
    { title: '顧客數', dataIndex: '顧客數', align: 'center', render: (v) => fmt(v) },
    {
      title: '重複率', dataIndex: '重複率', align: 'center', width: 84,
      render: (v) => {
        const p2 = Number(v) || 0;
        return <Text style={{ color: p2 >= 60 ? '#52c41a' : p2 >= 30 ? '#faad14' : '#ff7875' }}>{p2.toFixed(0)}%</Text>;
      },
    },
    { title: '最後訂桌', dataIndex: '最後訂桌', width: 100 },
    {
      title: '客戶（部分）', dataIndex: '客戶列表', ellipsis: true,
      render: (v) => (v ? <Text style={{ fontSize: 12 }}>{v.split('、').slice(0, 8).join('、')}{(v.split('、').length > 8) ? '…' : ''}</Text> : '-'),
    },
  ];

  const selfCadreCols = [
    { title: '排名', dataIndex: 'idx', width: 64, render: (_, __, i) => rankCell(i) },
    { title: '公關', dataIndex: '幹部', render: (v) => <Text strong>{v}</Text> },
    { title: '桌數', dataIndex: '桌數', align: 'center', render: (v) => fmt(v) },
    { title: '業績', dataIndex: '業績', align: 'right', render: (v) => money(v) },
    { title: '顧客數', dataIndex: '顧客數', align: 'center', render: (v) => fmt(v) },
    {
      title: '客戶（部分）', dataIndex: '客戶列表', ellipsis: true,
      render: (v) => (v ? <Text style={{ fontSize: 12 }}>{v.split('、').slice(0, 6).join('、')}{(v.split('、').length > 6) ? `…(共${v.split('、').length}位)` : ''}</Text> : '-'),
    },
  ];

  const selfTopCols = [
    { title: '排名', dataIndex: 'idx', width: 64, render: (_, __, i) => rankCell(i) },
    { title: '客戶', dataIndex: '客戶名', render: (v) => <Text strong>{v}</Text> },
    { title: '公關', dataIndex: '幹部' },
    { title: '訪次', dataIndex: '訪次', align: 'center', render: (v) => fmt(v) },
    { title: '業績', dataIndex: '業績', align: 'right', render: (v) => money(v) },
  ];

  // ---- 多月份比較 rows (newest first, with MoM growth + 公關 share) ----
  const monthlyRows = useMemo(() => {
    if (!data) return [];
    const asc = [...(data.monthly || [])].sort((a, b) => (a.月份 < b.月份 ? -1 : 1));
    const out = [];
    asc.forEach((row, i) => {
      const total = Number(row.公關業績) + Number(row.自訂業績);
      const prev = i > 0 ? Number(asc[i - 1].公關業績) + Number(asc[i - 1].自訂業績) : null;
      const mom = (prev && prev > 0) ? ((total - prev) / prev * 100) : null;
      const share = total > 0 ? Math.round(Number(row.公關業績) / total * 1000) / 10 : 0;
      // 各類別月增（桌數=絕對差、業績=%）
      let 幹部桌數月增 = null, 自訂桌數月增 = null, 幹部業績月增率 = null, 自訂業績月增率 = null;
      if (i > 0) {
        幹部桌數月增 = Number(row.公關桌數) - Number(asc[i - 1].公關桌數);
        自訂桌數月增 = Number(row.自訂桌數) - Number(asc[i - 1].自訂桌數);
        const pg = Number(asc[i - 1].公關業績), ps = Number(asc[i - 1].自訂業績);
        幹部業績月增率 = pg > 0 ? ((Number(row.公關業績) - pg) / pg * 100) : null;
        自訂業績月增率 = ps > 0 ? ((Number(row.自訂業績) - ps) / ps * 100) : null;
      }
      out.push({
        ...row,
        公關業績: Number(row.公關業績), 自訂業績: Number(row.自訂業績),
        公關費用: Number(row.公關費用),
        公關桌數: Number(row.公關桌數), 自訂桌數: Number(row.自訂桌數),
        總業績: total, 公關業績佔比: share, 月增率: mom,
        幹部桌數月增, 自訂桌數月增, 幹部業績月增率, 自訂業績月增率,
      });
    });
    return out.reverse();
  }, [data]);

  const currentMonth = dayjs().format('YYYY-MM');
  const monthCell = (v) => (
    <Space size={4}>
      <Text style={{ opacity: v === currentMonth ? 0.5 : 1 }}>{v}</Text>
      {v === currentMonth ? <Tag color="default">進行中</Tag> : null}
    </Space>
  );
  // 升降 cell：綠色▲升 / 紅色▼降 / 灰→持平；v=null 顯示 —
  const deltaCell = (v, isPct) => {
    if (v === null || v === undefined) return <Text type="secondary">—</Text>;
    if (v === 0) return <Text type="secondary">→ 0{isPct ? '%' : ''}</Text>;
    const up = v > 0;
    const txt = isPct ? `${up ? '+' : ''}${v.toFixed(1)}%` : String(Math.abs(v));
    return (
      <Text style={{ color: up ? '#52c41a' : '#ff7875', fontSize: 12 }}>
        {up ? '▲ +' : '▼ -'}{txt}
      </Text>
    );
  };
  const makeMonthCols = (tKey, pKey, dKey, rKey) => [
    { title: '月份', dataIndex: '月份', width: 130, render: monthCell },
    { title: '桌數', dataIndex: tKey, align: 'center', render: (v) => fmt(v) },
    {
      title: '桌數月增', dataIndex: dKey, align: 'center',
      render: (v, r) => (r.月份 === currentMonth ? <Tag color="default">進行中</Tag> : deltaCell(v, false)),
    },
    { title: '業績', dataIndex: pKey, align: 'right', render: (v) => money(v) },
    {
      title: '業績月增', dataIndex: rKey, align: 'center',
      render: (v, r) => (r.月份 === currentMonth ? <Tag color="default">進行中</Tag> : deltaCell(v, true)),
    },
  ];
  const 幹部MonthlyCols = makeMonthCols('公關桌數', '公關業績', '幹部桌數月增', '幹部業績月增率');
  const 自訂MonthlyCols = makeMonthCols('自訂桌數', '自訂業績', '自訂桌數月增', '自訂業績月增率');


  const pieData = useMemo(() => {
    if (!data) return [];
    return [
      { name: '幹部訂桌', value: Number(data.gossip.桌數), color: C_GOSSIP },
      { name: '自訂桌', value: Number(data.self.桌數), color: C_SELF },
    ];
  }, [data]);

  const feeRate = data && Number(data.gossip.業績) > 0
    ? (Number(data.gossip.公關費用) / Number(data.gossip.業績) * 100) : 0;

  return (
    <div className="ta-page">
      {/* Control Panel */}
      <div className="ta-controls">
        <div className="ta-header">
          <div>
            <Title level={2} className="ta-title">訂桌分析</Title>
            <Text style={{ color: 'rgba(255,255,255,0.75)' }}>幹部訂桌 × 自訂桌・多月份比較</Text>
          </div>
          <Space wrap>
            <DatePicker.RangePicker
              value={range}
              onChange={(v) => { dateRangeRef.current = v; setRange(v); if (v && v.length === 2) fetchData(v); }}
              allowClear={false}
            />
            <Button
              onClick={async () => {
                try {
                  const res = await api.get('/stats/months');
                  const months = res.data || [];
                  const win = months.slice(0, 3);
                  if (win.length > 0) setQuick([dayjs(`${win[win.length - 1]}-01`), dayjs(`${win[0]}-31`).endOf('month')]);
                } catch { /* ignore */ }
              }}
            >近3月</Button>
            <Button
              onClick={async () => {
                try {
                  const res = await api.get('/stats/months');
                  const months = res.data || [];
                  const win = months.slice(0, 6);
                  if (win.length > 0) setQuick([dayjs(`${win[win.length - 1]}-01`), dayjs(`${win[0]}-31`).endOf('month')]);
                } catch { /* ignore */ }
              }}
            >近6月</Button>
            <Button
              onClick={async () => {
                try {
                  const res = await api.get('/stats/months');
                  const months = res.data || [];
                  if (months.length > 0) setQuick([dayjs(`${months[months.length - 1]}-01`), dayjs(`${months[0]}-31`).endOf('month')]);
                } catch { /* ignore */ }
              }}
            >
              全部
            </Button>
            <Button type="primary" icon={<DownloadOutlined />} onClick={handleExcelExport}>
              Excel 下載
            </Button>
          </Space>
        </div>
      </div>

      {/* Dashboard */}
      <div className="ta-dashboard">
        {loading ? (
          <div style={{ textAlign: 'center', padding: 60 }}><Spin size="large" /></div>
        ) : !data ? (
          <Empty />
        ) : (
          <>
            {/* Overview cards */}
            <Row gutter={16}>
              <Col xs={12} md={8} lg={4}>
                <Card className="metric-card" size="small">
                  <Statistic title="幹部訂桌" value={Number(data.gossip.桌數)} suffix="桌" valueStyle={{ color: C_GOSSIP }} />
                  <Text type="secondary" style={{ fontSize: 12 }}>佔 {data.gossip.桌數佔比}% 桌數・{data.gossip.公關數} 位公關</Text>
                </Card>
              </Col>
              <Col xs={12} md={8} lg={4}>
                <Card className="metric-card" size="small">
                  <Statistic title="幹部訂桌業績" value={Number(data.gossip.業績)} prefix="NT$" valueStyle={{ color: C_GOSSIP }} />
                  <Text type="secondary" style={{ fontSize: 12 }}>佔 {data.gossip.業績佔比}% 業績</Text>
                </Card>
              </Col>
              <Col xs={12} md={8} lg={4}>
                <Card className="metric-card" size="small">
                  <Statistic title="公關費用" value={Number(data.gossip.公關費用)} prefix="NT$" valueStyle={{ color: '#f39c12' }} />
                  <Progress percent={Math.min(100, feeRate)} size="small" format={() => `${feeRate.toFixed(1)}% 費用率`} />
                </Card>
              </Col>
              <Col xs={12} md={8} lg={4}>
                <Card className="metric-card" size="small">
                  <Statistic title="自訂桌" value={Number(data.self.桌數)} suffix="桌" valueStyle={{ color: C_SELF }} />
                  <Text type="secondary" style={{ fontSize: 12 }}>佔 {data.self.桌數佔比}% 桌數・{data.self.幹部數} 位公關</Text>
                </Card>
              </Col>
              <Col xs={12} md={8} lg={4}>
                <Card className="metric-card" size="small">
                  <Statistic title="自訂業績" value={Number(data.self.業績)} prefix="NT$" valueStyle={{ color: C_SELF }} />
                  <Text type="secondary" style={{ fontSize: 12 }}>佔 {data.self.業績佔比}% 業績</Text>
                </Card>
              </Col>
              <Col xs={12} md={8} lg={4}>
                <Card className="metric-card" size="small">
                  <Statistic title="總業績" value={Number(data.total.業績)} prefix="NT$" valueStyle={{ color: '#fff' }} />
                  <Text type="secondary" style={{ fontSize: 12 }}>{data.total.桌數} 桌・{data.gossip.顧客數 + data.self.顧客數} 位顧客</Text>
                </Card>
              </Col>
            </Row>

            {/* Charts */}
            <Row gutter={16} style={{ marginTop: 16 }}>
              <Col xs={24} md={12}>
                <Card title={<span><BarChartOutlined /> 每日桌數（幹部訂桌 vs 自訂桌）</span>} className="chart-card" size="small">
                  <ResponsiveContainer width="100%" height={240}>
                    <ComposedChart data={data.daily}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#333" />
                      <XAxis dataKey="日期" stroke="#888" tickFormatter={(v) => v.slice(5)} />
                      <YAxis stroke="#888" />
                      <Tooltip
                        formatter={(v, n) => [v, n]}
                        contentStyle={{ background: 'rgba(26,26,46,.95)', border: '1px solid #333', borderRadius: 6 }}
                      />
                      <Legend />
                      <Bar dataKey="公關桌數" name="幹部訂桌" stackId="a" fill={C_GOSSIP} />
                      <Bar dataKey="自訂桌數" name="自訂桌" stackId="a" fill={C_SELF} />
                    </ComposedChart>
                  </ResponsiveContainer>
                </Card>
              </Col>
              <Col xs={24} md={12}>
                <Card title={<span><BarChartOutlined /> 每日業績趨勢（幹部訂桌 vs 自訂桌）</span>} className="chart-card" size="small">
                  <ResponsiveContainer width="100%" height={240}>
                    <ComposedChart data={data.daily}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#333" />
                      <XAxis dataKey="日期" stroke="#888" tickFormatter={(v) => v.slice(5)} />
                      <YAxis stroke="#888" tickFormatter={(v) => `${Math.round(v / 1000)}k`} />
                      <Tooltip
                        formatter={(v, n) => [money(v), n]}
                        contentStyle={{ background: 'rgba(26,26,46,.95)', border: '1px solid #333', borderRadius: 6 }}
                      />
                      <Legend />
                      <Line type="monotone" dataKey="公關業績" name="幹部訂桌業績" stroke={C_GOSSIP} strokeWidth={2} dot={false} />
                      <Line type="monotone" dataKey="自訂業績" name="自訂桌業績" stroke={C_SELF} strokeWidth={2} dot={false} />
                    </ComposedChart>
                  </ResponsiveContainer>
                </Card>
              </Col>
            </Row>

            {/* Multi-month comparison */}
            <Row gutter={16} style={{ marginTop: 16 }}>
              <Col xs={24}>
                <Card title={<span><BarChartOutlined /> 多月份比較（{data.monthly.length} 個月）</span>} className="chart-card" size="small">
                  <ResponsiveContainer width="100%" height={260}>
                    <ComposedChart data={monthlyRows}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#333" />
                      <XAxis dataKey="月份" stroke="#888" />
                      <YAxis yAxisId="amt" stroke="#888" tickFormatter={(v) => `${Math.round(v / 10000)}萬`} />
                      <YAxis yAxisId="pct" orientation="right" stroke="#888" unit="%" domain={[0, 100]} />
                      <Tooltip
                        formatter={(v, n) => (n === '幹部業績佔比' ? [`${v}%`, n] : [money(v), n])}
                        contentStyle={{ background: 'rgba(26,26,46,.95)', border: '1px solid #333', borderRadius: 6 }}
                      />
                      <Legend />
                      <Bar yAxisId="amt" dataKey="公關業績" name="幹部訂桌業績" fill={C_GOSSIP} />
                      <Bar yAxisId="amt" dataKey="自訂業績" name="自訂桌業績" fill={C_SELF} />
                      <Line yAxisId="pct" type="monotone" dataKey="公關業績佔比" name="幹部業績佔比" stroke="#f39c12" strokeWidth={2} dot={{ r: 3 }} />
                    </ComposedChart>
                  </ResponsiveContainer>
                  <Text strong style={{ color: C_GOSSIP, display: 'block', marginTop: 12 }}>幹部訂桌・每月升降</Text>
                  <Table
                    columns={幹部MonthlyCols}
                    dataSource={monthlyRows}
                    rowKey="月份"
                    pagination={false}
                    size="small"
                    style={{ marginTop: 4 }}
                    locale={{ emptyText: '選定的月份沒有資料' }}
                  />
                  <Text strong style={{ color: C_SELF, display: 'block', marginTop: 12 }}>自訂桌・每月升降</Text>
                  <Table
                    columns={自訂MonthlyCols}
                    dataSource={monthlyRows}
                    rowKey="月份"
                    pagination={false}
                    size="small"
                    style={{ marginTop: 4 }}
                    locale={{ emptyText: '選定的月份沒有資料' }}
                  />
                  <Text type="secondary" style={{ fontSize: 11, display: 'block', marginTop: 8 }}>▲升／▼降 為相對上一個月；※ 當前月（{currentMonth}）未跑完僅供參考</Text>
                </Card>
              </Col>
            </Row>

            {/* Gossip ranking */}
            <Row gutter={16} style={{ marginTop: 16 }}>
              <Col xs={24} md={16}>
                <Card title={<span><CrownOutlined /> 幹部訂桌・公關小姐排行（{data.gossip_ranking.length} 位）</span>} className="chart-card" size="small">
                  <Table
                    columns={gossipCols}
                    dataSource={data.gossip_ranking.map((r, i) => ({ ...r, idx: i }))}
                    rowKey="公關編號"
                    pagination={{ pageSize: 8, size: 'small' }}
                    size="small"
                    scroll={{ x: 900 }}
                    locale={{ emptyText: '本期無幹部訂桌紀錄' }}
                  />
                </Card>
              </Col>
              <Col xs={24} md={8}>
                <Card title={<span><UserOutlined /> 訂桌佔比</span>} className="chart-card" size="small" style={{ height: '100%' }}>
                  <ResponsiveContainer width="100%" height={200}>
                    <PieChart>
                      <Pie data={pieData} dataKey="value" nameKey="name" innerRadius={50} outerRadius={80} label>
                        {pieData.map((d) => <Cell key={d.name} fill={d.color} />)}
                      </Pie>
                      <Tooltip formatter={(v, n) => [`${fmt(v)} 桌（${data.total.桌數 > 0 ? (v / Number(data.total.桌數) * 100).toFixed(1) : 0}%）`, n]} />
                    </PieChart>
                  </ResponsiveContainer>
                </Card>
              </Col>
            </Row>

            {/* Self tables */}
            <Row gutter={16} style={{ marginTop: 16 }}>
              <Col xs={24} md={12}>
                <Card title={<span><TeamOutlined /> 自訂桌 依公關（{data.self_by_cadre.length} 位）</span>} className="chart-card" size="small">
                  <Table
                    columns={selfCadreCols}
                    dataSource={data.self_by_cadre.map((r, i) => ({ ...r, idx: i }))}
                    rowKey="幹部"
                    pagination={{ pageSize: 8, size: 'small' }}
                    size="small"
                    scroll={{ x: 560 }}
                    locale={{ emptyText: '本期無自訂桌紀錄' }}
                  />
                </Card>
              </Col>
              <Col xs={24} md={12}>
                <Card title={<span><DollarOutlined /> 自訂桌 TOP 客戶</span>} className="chart-card" size="small">
                  <Table
                    columns={selfTopCols}
                    dataSource={data.self_top_customers.map((r, i) => ({ ...r, idx: i }))}
                    rowKey={(r) => `${r.客戶名}-${r.幹部}`}
                    pagination={{ pageSize: 8, size: 'small' }}
                    size="small"
                    locale={{ emptyText: '本期無自訂桌紀錄' }}
                  />
                </Card>
              </Col>
            </Row>
          </>
        )}
      </div>
    </div>
  );
}

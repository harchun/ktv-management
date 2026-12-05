import { useState, useEffect } from 'react';
import { Table, Button, Modal, Form, Select, Input, InputNumber, DatePicker, message, Card, Row, Col, Space, Tag, Popconfirm, AutoComplete, Tooltip } from 'antd';
import zhTW from 'antd/locale/zh_TW';
import { PlusOutlined, EditOutlined, DeleteOutlined, DownloadOutlined, CalculatorOutlined } from '@ant-design/icons';
import dayjs from 'dayjs';
import api from '../utils/api';

const cardStyle = {
  background: 'rgba(26, 26, 46, 0.8)',
  border: '1px solid #333',
  borderRadius: 12,
};

// 自動計算：應發 = 保薪+節拆；實發 = 應發 − 經紀費合計 − 帶檯費 − 清潔費 − 事假 − 遲到 − 訂桌 + 自補 + 備註加扣
function calcFields(v) {
  const n = (x) => (x === undefined || x === null || x === '' ? 0 : Number(x));
  const out = { ...v };
  if (out.應發薪資 === undefined || out.應發薪資 === null || out.應發薪資 === '') {
    out.應發薪資 = n(out.保薪薪資) + n(out.節拆薪資);
  }
  if (out.檯費實發 === undefined || out.檯費實發 === null || out.檯費實發 === '') {
    out.檯費實發 = n(out.應發薪資) - n(out.經紀費合計) - n(out.帶檯費) - n(out.清潔費) - n(out.事假) - n(out.遲到) - n(out.訂桌) + n(out.自補) + n(out.備註加扣);
  }
  return out;
}

const money = (v) => (v === null || v === undefined || v === '' ? '-' : Number(v).toLocaleString('zh-TW'));

export default function GossipPayroll() {
  const [dataSource, setDataSource] = useState([]);
  const [loading, setLoading] = useState(false);
  const [weeks, setWeeks] = useState([]);
  const [meta, setMeta] = useState({ 名子: [], 小姐編號: [], 經紀人: [] });
  const [weekSel, setWeekSel] = useState('全部');
  const [brokerSel, setBrokerSel] = useState('');
  const [modalVisible, setModalVisible] = useState(false);
  const [editing, setEditing] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [form] = Form.useForm();

  const fetchData = async () => {
    setLoading(true);
    try {
      const params = {};
      if (weekSel !== '全部' && weekSel !== '') params.週期 = weekSel;
      if (brokerSel) params.經紀人 = brokerSel;
      const res = await api.get('/gossip-payrolls', { params });
      setDataSource(Array.isArray(res.data) ? res.data : []);
    } catch (err) {
      message.error('取得小姐薪資資料失敗');
    } finally {
      setLoading(false);
    }
  };

  const fetchMeta = async () => {
    try {
      const [wRes, mRes] = await Promise.all([
        api.get('/gossip-payrolls/weeks'),
        api.get('/gossip-payrolls/meta'),
      ]);
      const w = Array.isArray(wRes.data) ? wRes.data : [];
      setWeeks(w);
      setMeta(mRes.data || {});
      setWeekSel((prev) => {
        if (prev !== '全部' && !w.includes(prev)) return '全部';
        return prev;
      });
    } catch { /* ignore */ }
  };

  useEffect(() => { fetchMeta(); }, []);
  useEffect(() => { fetchData(); }, [weekSel, brokerSel]);

  const openAdd = () => {
    setEditing(null);
    form.resetFields();
    if (weekSel !== '全部') form.setFieldsValue({ 週期: weekSel });
    setModalVisible(true);
  };

  const openEdit = (row) => {
    setEditing(row);
    form.setFieldsValue({
      ...row,
      週期起: row.週期起 ? dayjs(row.週期起) : null,
      週期止: row.週期止 ? dayjs(row.週期止) : null,
    });
    setModalVisible(true);
  };

  const handleSave = async (values) => {
    if (submitting) return;
    setSubmitting(true);
    try {
      const payload = calcFields({
        ...values,
        週期起: values.週期起 ? values.週期起.format('YYYY-MM-DD') : null,
        週期止: values.週期止 ? values.週期止.format('YYYY-MM-DD') : null,
      });
      if (editing) {
        await api.put(`/gossip-payrolls/${editing.id}`, payload);
        message.success('修改成功');
      } else {
        await api.post('/gossip-payrolls', payload);
        message.success('新增成功');
      }
      setModalVisible(false);
      fetchData();
      fetchMeta();
    } catch (err) {
      message.error(err.response?.data?.error || '存檔失敗');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async (row) => {
    try {
      await api.delete(`/gossip-payrolls/${row.id}`);
      message.success('已刪除');
      fetchData();
    } catch (err) {
      message.error(err.response?.data?.error || '刪除失敗');
    }
  };

  const exportExcel = async () => {
    // 樣式完全比照參考 Google 表：A1:T2 合併標題(粗體20pt)＋粗體置中表頭＋全框線
    // 名子/經紀人 灰底(FFD0CECE)＋第一週訂桌欄＋底部合計列
    const ExcelJS = (await import('exceljs')).default;
    const THIN = { style: 'thin', color: { argb: 'FF000000' } };
    const thinBorder = { top: THIN, left: THIN, bottom: THIN, right: THIN };
    const GRAY = { argb: 'FFD0CECE' };
    // [表頭, DB 欄位, 灰底?]  — 順序與表頭文字照參考表
    const COLS = [
      ['編號', '小姐編號'], ['名子', '名子', 1], ['日保/節拆', '日保節拆'], ['保薪天數', '保薪天數'],
      ['節拆天數', '節拆天數'], ['總節數', '總節數'], ['經紀人', '經紀人', 1], ['經紀費', '經紀費'],
      ['經紀費   合計', '經紀費合計'], ['保薪薪資', '保薪薪資'], ['節拆薪資', '節拆薪資'], ['應發薪資', '應發薪資'],
      ['扣帶檯費', '帶檯費'], ['清潔費', '清潔費'], ['訂桌', '訂桌'], ['自補', '自補'],
      ['事假', '事假'], ['遲到', '遲到'], ['第一週\n訂桌', null], ['檯費實發', '檯費實發'],
    ];
    const TOTAL_KEYS = ['總節數', '經紀費', '經紀費合計', '保薪薪資', '節拆薪資', '應發薪資', '帶檯費', '清潔費', '訂桌', '自補', '事假', '遲到', '檯費實發'];
    const weekTitle = (wk) => {
      const m = String(wk).match(/(\d{2})(\d{2})~(\d{2})(\d{2})/);
      return m ? `${+m[1]}/${+m[2]}~${+m[3]}/${+m[4]}公關薪資表` : `${wk}公關薪資表`;
    };
    const toNum = (v) => {
      if (v === null || v === undefined || v === '') return null;
      const n = Number(v);
      return Number.isNaN(n) ? v : n;
    };
    // 依週期分組 → 一週一個工作表
    const byWeek = {};
    for (const r of dataSource) {
      const wk = r.週期 || '未分週';
      (byWeek[wk] = byWeek[wk] || []).push(r);
    }
    const weekList = Object.keys(byWeek).sort((a, b) => {
      const sa = (byWeek[a].find((x) => x.週期起) || {}).週期起 || a;
      const sb = (byWeek[b].find((x) => x.週期起) || {}).週期起 || b;
      return sa < sb ? -1 : sa > sb ? 1 : 0;
    });
    const wb = new ExcelJS.Workbook();
    for (const wk of weekList) {
      const rows = byWeek[wk];
      const ws = wb.addWorksheet(wk, { views: [{ showGridLines: false }] });
      // 欄寬照參考表
      const widths = { A: 4.44, B: 7.11, C: 8.56, D: 3.78, E: 4.44, F: 6.22, G: 11.44, H: 6.22, I: 7.22, J: 8, K: 8, L: 8, M: 7.11, N: 6.22, O: 4.56, P: 5.89, Q: 4.56, R: 4.56, S: 8, T: 8, U: 6.78, V: 6.78, W: 6.78, X: 6.78, Y: 6.78, Z: 6.78, AA: 6.78, AB: 6.78 };
      for (const [col, w] of Object.entries(widths)) ws.getColumn(col).width = w;
      // 標題列（A1:T2 合併，粗體 20pt 置中，全框線）
      ws.mergeCells(1, 1, 2, COLS.length);
      ws.getCell(1, 1).value = weekTitle(wk);
      for (let r = 1; r <= 2; r++) {
        for (let c = 1; c <= COLS.length; c++) {
          const cell = ws.getCell(r, c);
          cell.border = thinBorder;
        }
      }
      const tcell = ws.getCell(1, 1);
      tcell.font = { bold: true, size: 20 };
      tcell.alignment = { horizontal: 'center', vertical: 'middle' };
      ws.getRow(1).height = 16.5;
      ws.getRow(2).height = 16.5;
      // 表頭列（row 3）
      const hr = 3;
      COLS.forEach((c, i) => {
        const cell = ws.getCell(hr, i + 1);
        cell.value = c[0];
        cell.font = { bold: true, size: c[0] === '保薪天數' || c[0] === '節拆天數' ? 9 : c[0] === '扣帶檯費' ? 10 : 11 };
        cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
        cell.border = thinBorder;
        if (c[2]) cell.fill = { type: 'pattern', pattern: 'solid', fgColor: GRAY };
      });
      ws.getRow(hr).height = 34.5;
      // 資料列
      rows.forEach((row, idx) => {
        const rr = hr + 1 + idx;
        ws.getRow(rr).height = 19.5;
        COLS.forEach((c, i) => {
          const cell = ws.getCell(rr, i + 1);
          const key = c[1];
          cell.value = key ? toNum(row[key]) : null;
          cell.font = { bold: true, size: 11 };
          cell.alignment = { horizontal: 'center', vertical: 'middle' };
          cell.border = thinBorder;
          if (c[2]) cell.fill = { type: 'pattern', pattern: 'solid', fgColor: GRAY };
          if (key === '小姐編號') cell.numFmt = '0';
        });
      });
      // 合計列
      const tr = hr + rows.length + 1;
      const sum = (k) => rows.reduce((s, r) => s + (Number(r[k]) || 0), 0);
      COLS.forEach((c, i) => {
        const cell = ws.getCell(tr, i + 1);
        const key = c[1];
        cell.value = i === 1 ? '合計' : (key && TOTAL_KEYS.includes(key) ? sum(key) : null);
        cell.font = { bold: true, size: 11 };
        cell.alignment = { horizontal: 'center', vertical: 'middle' };
        cell.border = thinBorder;
        if (c[2]) cell.fill = { type: 'pattern', pattern: 'solid', fgColor: GRAY };
        if (key === '小姐編號') cell.numFmt = '0';
      });
    }
    const buf = await wb.xlsx.writeBuffer();
    const blob = new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = weekSel === '全部' ? '小姐薪資_全部.xlsx' : `小姐薪資_${weekSel}.xlsx`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const numCol = (title, key, width = 100) => ({
    title,
    dataIndex: key,
    width,
    align: 'right',
    render: money,
  });

  const columns = [
    { title: '週期', dataIndex: '週期', width: 110, fixed: 'left', render: (v) => v ? <Tag color="blue">{v}</Tag> : '-' },
    { title: '編號', dataIndex: '小姐編號', width: 70, fixed: 'left' },
    { title: '名子', dataIndex: '名子', width: 80, fixed: 'left', render: (v) => <strong>{v}</strong> },
    { title: '日保/節拆', dataIndex: '日保節拆', width: 90, align: 'right', render: money },
    numCol('保薪天數', '保薪天數', 80),
    numCol('節拆天數', '節拆天數', 80),
    numCol('總節數', '總節數', 80),
    { title: '經紀人', dataIndex: '經紀人', width: 110, render: (v) => v || '-' },
    numCol('經紀費', '經紀費', 90),
    numCol('經紀費合計', '經紀費合計', 100),
    numCol('保薪薪資', '保薪薪資', 100),
    numCol('節拆薪資', '節拆薪資', 100),
    { title: '應發薪資', dataIndex: '應發薪資', width: 100, align: 'right', render: money },
    numCol('帶檯費', '帶檯費', 90),
    numCol('清潔費', '清潔費', 90),
    numCol('事假', '事假', 80),
    numCol('遲到', '遲到', 80),
    numCol('訂桌', '訂桌', 90),
    numCol('自補', '自補', 90),
    {
      title: '檯費實發', dataIndex: '檯費實發', width: 110, align: 'right', fixed: 'right',
      render: (v) => {
        if (v === null || v === undefined || v === '') return '-';
        const n = Number(v);
        return <span style={{ color: n < 0 ? '#ff4d4f' : '#52c41a', fontWeight: 600 }}>{n.toLocaleString('zh-TW')}</span>;
      },
    },
    { title: '備註', dataIndex: '備註', width: 160, ellipsis: true, render: (v) => v ? <Tooltip title={v}>{v}</Tooltip> : '-' },
    {
      title: '操作', key: 'ops', width: 100, fixed: 'right',
      render: (_, row) => (
        <Space>
          <Button type="link" size="small" icon={<EditOutlined />} onClick={() => openEdit(row)} />
          <Popconfirm title="確定刪除此筆？" onConfirm={() => handleDelete(row)} okText="刪除" cancelText="取消">
            <Button type="link" size="small" danger icon={<DeleteOutlined />} />
          </Popconfirm>
        </Space>
      ),
    },
  ];

  return (
    <div>
      <Row gutter={[16, 16]}>
        <Col span={24}>
          <Card style={cardStyle}>
            <Row gutter={[16, 16]} align="middle">
              <Col>
                <Space>
                  <span style={{ color: '#aaa' }}>週期：</span>
                  <Select
                    style={{ width: 160 }}
                    value={weekSel}
                    onChange={setWeekSel}
                    options={[{ value: '全部', label: '全部週期' }, ...weeks.map((w) => ({ value: w, label: w }))]}
                  />
                </Space>
              </Col>
              <Col>
                <Space>
                  <span style={{ color: '#aaa' }}>經紀人：</span>
                  <Select
                    style={{ width: 160 }}
                    allowClear
                    showSearch
                    placeholder="全部"
                    value={brokerSel || undefined}
                    onChange={(v) => setBrokerSel(v || '')}
                    options={(meta.經紀人 || []).map((b) => ({ value: b, label: b }))}
                  />
                </Space>
              </Col>
              <Col flex="auto" />
              <Col>
                <Space>
                  <Button icon={<CalculatorOutlined />} onClick={() => {
                    // 快算提示
                    const n = (x) => Number(x) || 0;
                    message.info('實發 = 應發 − 經紀費合計 − 帶檯費 − 清潔費 − 事假 − 遲到 − 訂桌 + 自補 + 備註加扣');
                  }}>公式</Button>
                  <Button icon={<DownloadOutlined />} onClick={exportExcel}>下載 Excel</Button>
                  <Button type="primary" icon={<PlusOutlined />} onClick={openAdd}>新增紀錄</Button>
                </Space>
              </Col>
            </Row>
            <div style={{ marginTop: 16 }}>
              <Table
                rowKey="id"
                size="small"
                loading={loading}
                columns={columns}
                dataSource={dataSource}
                scroll={{ x: 2200 }}
                pagination={{ pageSize: 50, showSizeChanger: true, showTotal: (t) => `共 ${t} 筆` }}
                summary={(pages) => {
                  const sum = (k) => dataSource.reduce((s, r) => s + (Number(r[k]) || 0), 0);
                  return (
                    <Table.Summary fixed>
                      <Table.Summary.Row style={{ background: 'rgba(82,196,26,0.08)' }}>
                        <Table.Summary.Cell index={0} colSpan={4}><strong>合計（{dataSource.length} 筆）</strong></Table.Summary.Cell>
                        <Table.Summary.Cell index={4} />
                        <Table.Summary.Cell index={5} />
                        <Table.Summary.Cell index={6}><strong>{sum('總節數').toLocaleString('zh-TW')}</strong></Table.Summary.Cell>
                        <Table.Summary.Cell index={7} colSpan={2}><strong>{sum('經紀費合計').toLocaleString('zh-TW')}</strong></Table.Summary.Cell>
                        <Table.Summary.Cell index={9} colSpan={2}><strong>{sum('保薪薪資').toLocaleString('zh-TW')}</strong></Table.Summary.Cell>
                        <Table.Summary.Cell index={11}><strong>{sum('節拆薪資').toLocaleString('zh-TW')}</strong></Table.Summary.Cell>
                        <Table.Summary.Cell index={12}><strong>{sum('應發薪資').toLocaleString('zh-TW')}</strong></Table.Summary.Cell>
                        <Table.Summary.Cell index={13} colSpan={7} />
                        <Table.Summary.Cell index={14}><strong>{sum('檯費實發').toLocaleString('zh-TW')}</strong></Table.Summary.Cell>
                        <Table.Summary.Cell index={15} colSpan={2} />
                      </Table.Summary.Row>
                    </Table.Summary>
                  );
                }}
              />
            </div>
          </Card>
        </Col>
      </Row>

      <Modal
        title={editing ? '編輯小姐薪資' : '新增小姐薪資'}
        open={modalVisible}
        onCancel={() => setModalVisible(false)}
        onOk={() => form.submit()}
        confirmLoading={submitting}
        width={720}
        okText="存檔"
      >
        <Form form={form} layout="vertical" onFinish={handleSave} locale={zhTW}>
          <Row gutter={12}>
            <Col span={8}>
              <Form.Item name="週期" label="週期" rules={[{ required: true, message: '必填' }]}
                extra="既有週期可直接選，新週期手輸（例：1130~1206）">
                <AutoComplete
                  options={(weeks).map((w) => ({ value: w }))}
                  filterOption={(input, opt) => opt.value.toLowerCase().includes(input.toLowerCase())}
                />
              </Form.Item>
            </Col>
            <Col span={8}>
              <Form.Item name="名子" label="名子" rules={[{ required: true, message: '必填' }]}>
                <AutoComplete
                  options={(meta.名子 || []).map((n) => ({ value: n }))}
                  filterOption={(input, opt) => opt.value.toLowerCase().includes(input.toLowerCase())}
                />
              </Form.Item>
            </Col>
            <Col span={8}>
              <Form.Item name="小姐編號" label="小姐編號">
                <Input placeholder="例：2201" />
              </Form.Item>
            </Col>
          </Row>
          <Row gutter={12}>
            <Col span={8}>
              <Form.Item name="日保節拆" label="日保 / 節拆單價" extra="大數值=日保薪，90~120=節拆單價">
                <InputNumber style={{ width: '100%' }} min={0} />
              </Form.Item>
            </Col>
            <Col span={8}>
              <Form.Item name="保薪天數" label="保薪天數">
                <InputNumber style={{ width: '100%' }} min={0} />
              </Form.Item>
            </Col>
            <Col span={8}>
              <Form.Item name="節拆天數" label="節拆天數">
                <InputNumber style={{ width: '100%' }} min={0} />
              </Form.Item>
            </Col>
          </Row>
          <Row gutter={12}>
            <Col span={8}>
              <Form.Item name="總節數" label="總節數">
                <InputNumber style={{ width: '100%' }} min={0} />
              </Form.Item>
            </Col>
            <Col span={8}>
              <Form.Item name="經紀人" label="經紀人（公司/人）">
                <AutoComplete
                  options={(meta.經紀人 || []).map((b) => ({ value: b }))}
                  filterOption={(input, opt) => opt.value.toLowerCase().includes(input.toLowerCase())}
                />
              </Form.Item>
            </Col>
            <Col span={8}>
              <Form.Item name="經紀費" label="經紀費（週）">
                <InputNumber style={{ width: '100%' }} min={0} />
              </Form.Item>
            </Col>
          </Row>
          <Row gutter={12}>
            <Col span={8}>
              <Form.Item name="保薪薪資" label="保薪薪資" extra="= 日保 × 保薪天數">
                <InputNumber style={{ width: '100%' }} min={0} />
              </Form.Item>
            </Col>
            <Col span={8}>
              <Form.Item name="節拆薪資" label="節拆薪資" extra="= 節拆單價 × 總節數">
                <InputNumber style={{ width: '100%' }} min={0} />
              </Form.Item>
            </Col>
            <Col span={8}>
              <Form.Item name="應發薪資" label="應發薪資" extra="空白則自動＝保薪+節拆">
                <InputNumber style={{ width: '100%' }} min={0} />
              </Form.Item>
            </Col>
          </Row>
          <Row gutter={12}>
            <Col span={8}>
              <Form.Item name="經紀費合計" label="經紀費合計">
                <InputNumber style={{ width: '100%' }} min={0} />
              </Form.Item>
            </Col>
            <Col span={8}>
              <Form.Item name="帶檯費" label="扣帶檯費">
                <InputNumber style={{ width: '100%' }} min={0} />
              </Form.Item>
            </Col>
            <Col span={8}>
              <Form.Item name="清潔費" label="清潔費">
                <InputNumber style={{ width: '100%' }} min={0} />
              </Form.Item>
            </Col>
          </Row>
          <Row gutter={12}>
            <Col span={8}>
              <Form.Item name="事假" label="事假扣款">
                <InputNumber style={{ width: '100%' }} min={0} />
              </Form.Item>
            </Col>
            <Col span={8}>
              <Form.Item name="遲到" label="遲到扣款">
                <InputNumber style={{ width: '100%' }} min={0} />
              </Form.Item>
            </Col>
            <Col span={8}>
              <Form.Item name="訂桌" label="訂桌（預扣）">
                <InputNumber style={{ width: '100%' }} min={0} />
              </Form.Item>
            </Col>
          </Row>
          <Row gutter={12}>
            <Col span={8}>
              <Form.Item name="自補" label="自補">
                <InputNumber style={{ width: '100%' }} />
              </Form.Item>
            </Col>
            <Col span={8}>
              <Form.Item name="備註加扣" label="備註加、扣款">
                <InputNumber style={{ width: '100%' }} />
              </Form.Item>
            </Col>
            <Col span={8}>
              <Form.Item name="檯費實發" label="檯費實發" extra="空白則自動計算">
                <InputNumber style={{ width: '100%' }} />
              </Form.Item>
            </Col>
          </Row>
          <Row gutter={12}>
            <Col span={8}>
              <Form.Item name="週期起" label="週期起">
                <DatePicker style={{ width: '100%' }} />
              </Form.Item>
            </Col>
            <Col span={8}>
              <Form.Item name="週期止" label="週期止">
                <DatePicker style={{ width: '100%' }} />
              </Form.Item>
            </Col>
            <Col span={8}>
              <Form.Item name="備註" label="備註">
                <Input.TextArea rows={1} />
              </Form.Item>
            </Col>
          </Row>
        </Form>
      </Modal>
    </div>
  );
}

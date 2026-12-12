import { useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useLocation, useNavigate } from 'react-router-dom';
import { CheckCircle2, CreditCard, ExternalLink, QrCode, RefreshCw, ShieldCheck } from 'lucide-react';
import { get, post, money, errorMessage } from './api';
import { useToast } from './state';
import { Button, Field, Modal } from './ui';
import './wallet-topup.css';

export type PaymentOrder = {
  _id: string; amount: number; provider: 'payos' | 'demo';
  status: 'pending' | 'completed' | 'cancelled' | 'expired'; orderCode?: number;
  checkoutUrl?: string; qrImage?: string; accountNumber?: string; accountName?: string;
  description?: string; expiresAt?: string; createdAt: string;
};
export type WalletSummary = {
  balance: number; transactions: import('./types').Ledger[]; orders: PaymentOrder[];
  payment: { provider: 'payos' | 'demo' | 'unavailable'; available: boolean; minAmount: number; maxAmount: number };
};

const presets = [50000, 100000, 200000, 500000];
const statusText = { completed: 'Nạp ví thành công', cancelled: 'Đơn thanh toán đã hủy', expired: 'Đơn thanh toán đã hết hạn' };

export default function WalletTopup({ open, onClose, wallet, verified, showPending, onUpdate }: {
  open: boolean; onClose: () => void; wallet?: WalletSummary; verified: boolean;
  showPending: boolean; onUpdate: () => Promise<void>;
}) {
  const [amount, setAmount] = useState('100000');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [order, setOrder] = useState<PaymentOrder | null>(null);
  const key = useRef(crypto.randomUUID());
  const submitting = useRef(false);
  const updated = useRef('');
  const cache = useQueryClient();
  const notify = useToast(state => state.notify);
  const location = useLocation(), navigate = useNavigate();
  const callbackId = new URLSearchParams(location.search).get('payment')
    || new URLSearchParams(window.location.search).get('payment');
  const [dismissedCallback, setDismissedCallback] = useState('');
  const activeId = order?._id || (callbackId !== dismissedCallback && /^[a-f\d]{24}$/i.test(callbackId || '') ? callbackId : null);
  const payment = useQuery({
    queryKey: ['payment', activeId], queryFn: () => get<PaymentOrder>(`/wallet/orders/${activeId}`),
    enabled: Boolean(activeId), retry: false, staleTime: 0,
    refetchInterval: query => query.state.data?.status === 'pending' || query.state.status === 'error' ? 5000 : false,
    refetchIntervalInBackground: false, refetchOnWindowFocus: true
  });
  const current = payment.data || order;
  const terminal = current && current.status !== 'pending';
  const demo = wallet?.payment.provider === 'demo';
  const numericAmount = Number(amount);
  const valid = /^\d+$/.test(amount) && Number.isSafeInteger(numericAmount) && numericAmount >= 10000 && numericAmount <= 5000000;
  const amountError = amount !== '' && !valid ? 'Nhập số tiền nguyên từ 10.000đ đến 5.000.000đ.' : '';
  const pending = (wallet?.orders || []).filter(item => item.provider === 'payos' && item.status === 'pending');

  useEffect(() => {
    if (current?.status === 'completed' && updated.current !== current._id) {
      updated.current = current._id;
      void onUpdate().catch(() => notify('Thanh toán đã được xác nhận. Hãy tải lại số dư ví.', 'error'));
      notify(`Đã nạp ${money(current.amount)} vào ví${current.provider === 'demo' ? ' demo' : ''}.`);
    }
  }, [current?._id, current?.status]);

  function changeAmount(value: string) {
    if (value !== amount) key.current = crypto.randomUUID();
    setAmount(value); setError('');
  }

  async function checkout() {
    if (submitting.current || !valid || !verified || !wallet?.payment.available) return;
    submitting.current = true; setBusy(true); setError('');
    try {
      const result = await post<PaymentOrder>('/wallet/topup', { amount: numericAmount, key: key.current });
      setOrder(result); key.current = crypto.randomUUID();
      cache.setQueryData(['payment', result._id], result);
      onClose();
      void cache.invalidateQueries({ queryKey: ['wallet'] });
    } catch (err) { setError(errorMessage(err)); }
    finally { submitting.current = false; setBusy(false); }
  }

  function closePayment() {
    if (busy) return;
    setOrder(null);
    if (callbackId) {
      setDismissedCallback(callbackId);
      const search = new URLSearchParams(location.search);
      for (const name of ['payment', 'code', 'id', 'cancel', 'status', 'orderCode']) search.delete(name);
      navigate({ pathname: location.pathname, search: search.toString() }, { replace: true });
    }
    void cache.invalidateQueries({ queryKey: ['wallet'] });
  }

  async function cancelPayment() {
    if (!current || busy) return;
    setBusy(true); setError('');
    try {
      const result = await post<PaymentOrder>(`/wallet/orders/${current._id}/cancel`);
      setOrder(result); cache.setQueryData(['payment', result._id], result);
      await cache.invalidateQueries({ queryKey: ['wallet'] });
    } catch (err) { setError(errorMessage(err)); }
    finally { setBusy(false); }
  }

  return <>
    {showPending && pending.length > 0 && <section className="payment-pending" aria-label="Đơn nạp ví đang chờ">
      <h3><QrCode size={19} aria-hidden />Đơn nạp đang chờ thanh toán</h3>
      {pending.map(item => <div className="payment-pending-row" key={item._id}>
        <span><strong>{money(item.amount)}</strong><small>Đơn #{item.orderCode}</small></span>
        <Button className="secondary compact" onClick={() => { setOrder(item); setError(''); }}>Xem thanh toán</Button>
      </div>)}
    </section>}
    {open && !activeId && <Modal title="Nạp tiền vào ví" description={demo ? 'Chế độ demo đang bật. Thao tác này chỉ cộng số dư thử nghiệm.' : 'Chọn hoặc nhập số tiền, sau đó bấm thanh toán qua PayOS.'} onClose={() => { if (!busy) { setError(''); onClose(); } }}>
      <form className="form-stack payment-form" onSubmit={event => { event.preventDefault(); void checkout(); }}>
        <div className="payment-provider"><CreditCard size={22} aria-hidden /><div><strong>{demo ? 'Ví thử nghiệm' : 'payOS'}</strong><small>{demo ? 'Không phát sinh giao dịch ngân hàng' : 'Chuyển khoản ngân hàng · VietQR'}</small></div><ShieldCheck size={20} aria-hidden /></div>
        <div className="amount-presets" role="group" aria-label="Chọn số tiền nạp">{presets.map(value => <button type="button" key={value} className={`pill ${numericAmount === value ? 'selected' : ''}`} aria-pressed={numericAmount === value} disabled={busy} onClick={() => changeAmount(String(value))}>{money(value)}</button>)}</div>
        <Field label="Số tiền muốn nạp (VNĐ)"><input type="text" inputMode="numeric" autoComplete="off" value={amount} disabled={busy} aria-invalid={Boolean(amountError)} aria-describedby="topup-amount-help" onChange={event => changeAmount(event.target.value)} /></Field>
        <p id="topup-amount-help" className={amountError ? 'form-error' : 'muted small-text'}>{amountError || 'Tối thiểu 10.000đ · Tối đa 5.000.000đ'}</p>
        <div className="payment-total"><span>Số tiền nạp vào ví</span><strong>{money(valid ? numericAmount : 0)}</strong></div>
        {!verified && <p className="form-error" role="alert">Bạn cần xác minh email trước khi nạp ví.</p>}
        {wallet && !wallet.payment.available && <p className="form-error" role="alert">Thanh toán PayOS chưa được cấu hình. Vui lòng liên hệ quản trị viên.</p>}
        {error && <p className="form-error" role="alert">{error}</p>}
        <Button type="submit" className="full" busy={busy} disabled={!valid || !verified || !wallet?.payment.available}><CreditCard size={18} aria-hidden />{demo ? 'Nạp thử' : 'Thanh toán'} {money(valid ? numericAmount : 0)}</Button>
        <p className="muted small-text">{demo ? 'Số dư demo chỉ dùng để thử các chức năng của ứng dụng.' : 'Ví tự động cập nhật khi giao dịch được xác nhận. Bạn có thể mở lại đơn đang chờ sau khi đóng cửa sổ.'}</p>
      </form>
    </Modal>}
    {activeId && <Modal title={terminal ? statusText[current.status as keyof typeof statusText] : 'Thanh toán nạp ví'} description={terminal ? 'Trạng thái được xác nhận bởi máy chủ.' : 'Quét mã bằng ứng dụng ngân hàng hoặc mở trang thanh toán PayOS.'} onClose={closePayment}>
      <div className="form-stack payment-details" aria-live="polite">
        {!current && payment.isPending && <p role="status">Đang kiểm tra đơn thanh toán…</p>}
        {current && <>
          <div className="payment-total"><span>{current.status === 'completed' ? 'Đã nạp vào ví' : 'Số tiền cần thanh toán'}</span><strong>{money(current.amount)}</strong></div>
          {current.status === 'completed' ? <div className="payment-result"><CheckCircle2 size={42} aria-hidden /><p>Số dư và lịch sử giao dịch đã được cập nhật.</p></div> : terminal ? <p>Đơn này đã {current.status === 'cancelled' ? 'hủy' : 'hết hạn'}. Bạn có thể tạo một đơn nạp mới.</p> : <>
            {current.qrImage && <img className="payment-qr" src={current.qrImage} width={280} height={280} alt={`Mã VietQR thanh toán ${money(current.amount)} cho đơn ${current.orderCode}`} />}
            {current.accountNumber && <dl className="payment-bank"><div><dt>Người nhận</dt><dd>{current.accountName}</dd></div><div><dt>Số tài khoản</dt><dd>{current.accountNumber}</dd></div><div><dt>Nội dung chuyển khoản</dt><dd>{current.description}</dd></div></dl>}
            {current.checkoutUrl && <a className="button full" href={current.checkoutUrl} target="_blank" rel="noopener noreferrer">Mở trang thanh toán PayOS<ExternalLink size={17} aria-hidden /></a>}
            <p className="payment-waiting" role="status"><RefreshCw size={17} aria-hidden />Đang chờ xác nhận thanh toán</p>
            {current.expiresAt && <p className="muted small-text">Hạn thanh toán: {new Date(current.expiresAt).toLocaleString('vi-VN')}</p>}
            <p className="muted small-text">Chuyển đúng số tiền và nội dung của đơn. Ví sẽ được cộng tiền một lần sau khi PayOS xác nhận.</p>
          </>}
        </>}
        {(error || payment.isError) && <p className="form-error" role="alert">{error || errorMessage(payment.error)}</p>}
        {(!terminal || payment.isError) && <Button className="secondary full" busy={payment.isFetching} onClick={() => { setError(''); void payment.refetch(); }}>Kiểm tra lại trạng thái</Button>}
        {current?.status === 'pending' && <Button className="secondary full" busy={busy} onClick={cancelPayment}>Hủy đơn thanh toán</Button>}
        {terminal && <Button className="full" onClick={closePayment}>Về ví của tôi</Button>}
      </div>
    </Modal>}
  </>;
}

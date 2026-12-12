import { Field } from '../ui';

/** Keep the friendly editor and the advanced JSON view on a single value. */
export default function AdminBookFields({text,onChange}:{text:string;onChange:(text:string)=>void}) {
 let book:Record<string,any>;
 try { book=JSON.parse(text); if(!book||Array.isArray(book)||typeof book!=='object')throw new Error(); }
 catch { return <p className="form-error" role="status">Sửa JSON hợp lệ bên dưới để tiếp tục dùng biểu mẫu.</p>; }
 const update=(name:string,value:unknown)=>onChange(JSON.stringify({...book,[name]:value},null,2));
 const license=(name:string,value:unknown)=>update('license',{...book.license,[name]:value});
 const slug=()=>update('slug',String(book.title||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/đ/gi,'d').toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,''));
 return <div className="form-stack admin-book-fields">
  <div className="admin-field-grid" style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(min(200px,100%),1fr))',gap:16}}>
   <Field label="Tên sách"><input value={book.title||''} maxLength={200} onChange={event=>update('title',event.target.value)} required/></Field>
   <Field label="Tác giả"><input value={book.author||''} maxLength={200} onChange={event=>update('author',event.target.value)} required/></Field>
   <Field label="Đường dẫn sách (slug)"><input value={book.slug||''} pattern="[a-z0-9-]+" maxLength={220} onChange={event=>update('slug',event.target.value)} required/><button type="button" className="text-link" onClick={slug}>Tạo từ tên sách</button></Field>
   <Field label="Thể loại" hint="Phân cách các thể loại bằng dấu phẩy."><input value={Array.isArray(book.genres)?book.genres.join(','):''} onChange={event=>update('genres',event.target.value.split(','))} onBlur={event=>update('genres',event.target.value.split(',').map(value=>value.trim()).filter(Boolean))}/></Field>
   <Field label="Ngôn ngữ"><select value={book.language||'en'} onChange={event=>update('language',event.target.value)}><option value="vi">Tiếng Việt</option><option value="en">Tiếng Anh</option></select></Field>
   <Field label="Định dạng"><select value={book.format||'Book'} onChange={event=>update('format',event.target.value)}>{[['Book','Sách văn bản'],['Poetry','Thơ'],['Essay','Tiểu luận'],['Comic','Truyện tranh'],['Manga','Manga'],['Manhwa','Manhwa'],['Manhua','Manhua']].map(([value,label])=><option value={value} key={value}>{label}</option>)}</select></Field>
   <Field label="Ảnh bìa"><input value={book.cover||''} onChange={event=>update('cover',event.target.value)} placeholder="/assets/covers/ten-sach.webp"/></Field>
   <Field label="Ảnh banner"><input value={book.banner||''} onChange={event=>update('banner',event.target.value)} placeholder="/assets/covers/ten-sach.webp"/></Field>
   <Field label="Nhà xuất bản / nguồn ấn bản"><input value={book.publisher||''} maxLength={200} onChange={event=>update('publisher',event.target.value)}/></Field>
   <Field label="Năm xuất bản" hint="Để trống nếu chưa xác minh."><input type="number" min={-3000} max={2200} value={book.year??''} onChange={event=>update('year',event.target.value?Number(event.target.value):undefined)}/></Field>
  </div>
  <Field label="Mô tả"><textarea value={book.description||''} minLength={10} maxLength={10000} onChange={event=>update('description',event.target.value)} rows={4}/></Field>
  <Field label="Giới thiệu thêm"><textarea value={book.introduction||''} maxLength={20000} onChange={event=>update('introduction',event.target.value)} rows={3}/></Field>
  <div className="admin-field-grid" style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(min(180px,100%),1fr))',gap:16}}>
   <Field label="Quyền truy cập"><select value={book.access||'external'} onChange={event=>update('access',event.target.value)}><option value="free">Đọc miễn phí</option><option value="rentable">Thuê / mua bằng ví</option><option value="external">Chỉ đọc tại nguồn</option></select></Field>
   <Field label="Giá (VNĐ)"><input type="number" min={0} max={100000000} value={book.price??0} onChange={event=>update('price',Number(event.target.value))}/></Field>
   <Field label="Thời hạn thuê (ngày)"><input type="number" min={1} max={365} value={book.days??7} onChange={event=>update('days',Number(event.target.value))}/></Field>
   <Field label="Tỷ lệ hoàn tiền (0–1)"><input type="number" min={0} max={1} step={0.01} value={book.refundRate??0.8} onChange={event=>update('refundRate',Number(event.target.value))}/></Field>
   <Field label="Tỷ lệ phạt trễ mỗi ngày (0–1)"><input type="number" min={0} max={1} step={0.01} value={book.penaltyRate??0.1} onChange={event=>update('penaltyRate',Number(event.target.value))}/></Field>
   <Field label="Trạng thái xuất bản"><select value={book.status||'completed'} onChange={event=>update('status',event.target.value)}><option value="completed">Hoàn thành</option><option value="ongoing">Đang phát hành</option><option value="hiatus">Tạm dừng</option></select></Field>
  </div>
  <h3>Nguồn và quyền sử dụng</h3>
  <Field label="Tên giấy phép"><input value={book.license?.name||''} maxLength={200} onChange={event=>license('name',event.target.value)}/></Field>
  <Field label="URL giấy phép"><input type="url" value={book.license?.url||''} onChange={event=>license('url',event.target.value)} placeholder="https://…"/></Field>
  <Field label="URL nguồn tác phẩm"><input type="url" value={book.license?.source||''} onChange={event=>license('source',event.target.value)} placeholder="https://…"/></Field>
  <Field label="Ghi công và bằng chứng"><textarea value={book.license?.attribution||''} maxLength={5000} rows={3} onChange={event=>license('attribution',event.target.value)}/></Field>
  <div className="form-stack">
   <label className="admin-toggle"><input type="checkbox" checked={!!book.license?.verified} onChange={event=>license('verified',event.target.checked)}/> Đã đối chiếu bằng chứng quyền sử dụng</label>
   <label className="admin-toggle"><input type="checkbox" checked={book.hidden!==false} onChange={event=>update('hidden',event.target.checked)}/> Ẩn khỏi thư viện công khai</label>
   <label className="admin-toggle"><input type="checkbox" checked={!!book.featured} onChange={event=>update('featured',event.target.checked)}/> Đưa vào tuyển chọn nổi bật</label>
  </div>
 </div>;
}

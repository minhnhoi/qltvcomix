import {useState} from 'react';
import {Link} from 'react-router-dom';
import {useQuery,useQueries} from '@tanstack/react-query';
import {motion,useScroll,useTransform,useReducedMotion} from 'motion/react';
import {ArrowDown,ArrowUpRight,BookOpen,Check,Globe2,MoveUpRight,Sparkles,Bookmark,ArrowRight} from 'lucide-react';
import {get} from '../api';
import {useAuth} from '../state';
import type {Catalog,Library} from '../types';
import {BookLink} from '../book-flight';
import {BookCard,SectionTitle,Reveal,Skeleton,ErrorState,Empty} from '../ui';
import {ReadingHighlights} from '../lucian-glow';

type Genre={name:string;count:number};
const campaigns=[
 {label:'01 / ĐI QUA NHỮNG MIỀN ĐẤT',title:<>Đi xa hơn.<br/>Qua từng trang.</>,genre:'Phiêu lưu',link:'Bắt đầu chuyến đi'},
 {label:'02 / MỘT CHÚT RUNG ĐỘNG',title:<>Có những điều<br/>chỉ sách mới kể.</>,genre:'Lãng mạn',link:'Tìm một chuyện tình'},
 {label:'03 / CHO TÂM TRÍ TÒ MÒ',title:<>Một ý tưởng.<br/>Một thế giới mới.</>,genre:'Khoa học',link:'Khám phá điều mới'}
];

export default function Home(){
 const [genre,setGenre]=useState('');
 const user=useAuth(state=>state.user);
 const catalog=useQuery({queryKey:['home',genre],queryFn:()=>get<Catalog>('/books',{limit:12,sort:'featured',...(genre?{genre}:{language:'en'})})});
 const featured=useQuery({queryKey:['hero-books'],queryFn:()=>get<Catalog>('/books',{limit:8,sort:'featured'})});
 const vietnamese=useQuery({queryKey:['vietnamese-books'],queryFn:()=>get<Catalog>('/books',{language:'vi',limit:6,sort:'featured'})});
 const genres=useQuery({queryKey:['genres'],queryFn:()=>get<Genre[]>('/genres')});
 const classics=useQuery({queryKey:['home-classics'],queryFn:()=>get<Catalog>('/books',{limit:4,genre:'Văn học kinh điển',language:'en',sort:'featured'})});
 const history=useQuery({queryKey:['home-history',user?._id],queryFn:()=>get<Library>('/users/library',{view:'history',limit:3}),enabled:!!user});
 const books=vietnamese.data?.items.length?vietnamese.data.items:featured.data?.items||[];
 const {scrollY}=useScroll(),reduced=useReducedMotion();
 const floatY=useTransform(scrollY,[0,750],[0,-45]);
 const collectionBooks=useQueries({queries:campaigns.map(item=>({queryKey:['collection-book',item.genre],queryFn:()=>get<Catalog>('/books',{genre:item.genre,limit:1,sort:'featured'})}))});
 return <>
  <section className="paper-hero library-hero"><div className="hero-grain" aria-hidden="true"/><div className="container">
   <div className="hero-masthead"><span><i/>COMIX / KHÔNG GIAN ĐỌC CỦA BẠN</span><span>CHẬM MỘT NHỊP. MỞ MỘT TRANG.</span></div>
   <div className="paper-hero-grid"><motion.div className="paper-hero-copy" initial={reduced?false:{opacity:0,y:25}} animate={{opacity:1,y:0}} transition={{duration:.7,ease:[.16,1,.3,1]}}>
    <Link to="/discover?language=vi" className="hero-pretitle"><span className="edition-dot"/>GÓC VĂN HỌC VIỆT NAM<ArrowUpRight size={14}/></Link>
    <h1>Mở một trang.<br/><em>Chạm một thế giới.</em></h1>
    <p className="hero-description-new">Một câu chuyện thân quen bằng tiếng Việt. Một miền đất mới qua trang sách thế giới. Tìm điều khiến bạn tò mò, và đọc theo nhịp của riêng mình.</p>
    <div className="hero-primary-link"><Link className="button" to="/discover">Khám phá thư viện<ArrowUpRight size={18}/></Link><Link className="hero-secondary-link" to="/discover?language=vi">Ghé kệ sách Việt<ArrowRight size={16}/></Link></div>
    <div className="hero-bottom-note"><Check size={15}/><span>Tác phẩm thật · Nguồn rõ ràng</span><span className="hero-note-divider"/><span>Đọc thử không cần tài khoản</span></div>
   </motion.div><motion.div className="book-universe" style={reduced?undefined:{y:floatY}}>
    <div className="universe-halo" aria-hidden="true"/><Sparkles className="universe-star" strokeWidth={1} aria-hidden="true"/>
    {featured.isError&&!books.length?<div className="hero-load-state"><BookOpen size={42}/><p>Những câu chuyện đang đợi bạn.</p><Link to="/discover">Đến thư viện<ArrowRight size={16}/></Link></div>:!books.length?Array.from({length:5},(_,index)=><div key={index} className={`hero-book hero-book-${index} hero-book-loading`}/>):books.slice(0,5).map((book,index)=><motion.div key={book._id} className={`hero-book hero-book-${index}`} initial={reduced?false:{opacity:0,y:40}} animate={{opacity:1,y:0}} transition={{duration:.7,delay:index*.1,ease:[.16,1,.3,1]}} whileHover={reduced?undefined:{scale:1.05,y:-14,zIndex:12}}><BookLink book={book} label={`Khám phá ${book.title}`}><img src={book.cover} alt={`Bìa ${book.title}`} width="300" height="450" fetchPriority={index===0?'high':'auto'}/></BookLink></motion.div>)}
    <div className="orbit-note"><BookOpen size={23} strokeWidth={1.4}/><div><strong>Ở đây, luôn có một trang mới.</strong><small>Một khoảng riêng, dành cho điều đáng đọc.</small></div></div><div className="hero-seal">CHỌN SÁCH<br/>THEO NHỊP<br/>CỦA BẠN</div>
   </motion.div></div>
   <div className="hero-floor"><div><strong>{featured.data?.total??'—'}</strong><span>đầu sách trong thư viện</span></div><div><strong>{vietnamese.data?.total??'—'}</strong><span>tác phẩm tiếng Việt</span></div><div><strong>{genres.data?.length??'—'}</strong><span>thể loại để khám phá</span></div><button className="hero-scroll" onClick={()=>document.getElementById('vietnamese-shelf')?.scrollIntoView({behavior:reduced?'instant':'smooth'})}>Chọn một câu chuyện<ArrowDown size={15}/></button></div>
  </div></section>
  {!!history.data?.progress.length&&<section className="container continue-section"><div className="continue-heading"><Bookmark size={19}/><h2>Tiếp nối câu chuyện của {user?.name.split(' ').at(-1)}.</h2><Link className="text-link" to="/account/history">Lịch sử đọc<ArrowUpRight size={16}/></Link></div><div className="continue-grid">{history.data.progress.map(item=><Link className="continue-book" key={item._id} to={`/books/${item.book.slug}`}><img src={item.book.cover} alt={`Bìa ${item.book.title}`} width="58" height="82"/><div><span>TRANG {item.page} · ĐÃ LƯU VỊ TRÍ</span><h3>{item.book.title}</h3><p>{item.book.author}</p></div><ArrowUpRight size={18}/></Link>)}</div></section>}
  <section className="container section-new vietnamese-section" id="vietnamese-shelf"><div className="vietnamese-heading"><div><p className="eyebrow"><span className="edition-dot"/> NHỮNG TRANG VIẾT GẦN GŨI</p><h2>Tiếng Việt.<br className="mobile-break"/><em> Một miền thương nhớ.</em></h2><p>Tìm lại một giọng văn quen, hay gặp một tác phẩm Việt lần đầu. Văn bản tiếng Việt, có dẫn nguồn để bạn tìm hiểu thêm.</p></div><Link className="text-link" to="/discover?language=vi">Ghé kệ sách Việt<ArrowUpRight size={18}/></Link></div>
   {vietnamese.isPending?<Skeleton count={6}/>:vietnamese.isError?<ErrorState error={vietnamese.error} retry={()=>vietnamese.refetch()}/>:vietnamese.data.items.length?<div className="book-grid">{vietnamese.data.items.map((book,index)=><BookCard key={book._id} book={book} index={index}/>)}</div>:<Empty title="Kệ sách Việt đang được cập nhật" text="Bạn vẫn có thể khám phá những tác phẩm khác trong thư viện."><Link to="/discover" className="text-link">Khám phá thư viện<ArrowUpRight size={16}/></Link></Empty>}
  </section>
  <Reveal className="container"><div className="library-promise"><span><BookOpen size={21}/><b>Đọc theo cách bạn thích</b><small>Sách lật hoặc trang cuộn</small></span><span><Globe2 size={21}/><b>Biết rõ mình đang đọc gì</b><small>Ngôn ngữ và nguồn tác phẩm</small></span><span><Bookmark size={21}/><b>Giữ lại trang đang đọc</b><small>Đồng bộ khi đăng nhập</small></span></div></Reveal>
  <section className="container section-new"><SectionTitle label="MỖI CẢM HỨNG, MỘT KỆ SÁCH" title="Cuốn sách tiếp theo của bạn." to="/discover"/>
   <div className="genre-rail" role="group" aria-label="Lọc gợi ý theo thể loại"><button className={`genre-chip ${!genre?'active':''}`} aria-pressed={!genre} onClick={()=>setGenre('')}>Mở ra thế giới</button>{genres.data?.slice(0,12).map(item=><button className={`genre-chip ${genre===item.name?'active':''}`} key={item.name} onClick={()=>setGenre(item.name)} aria-pressed={genre===item.name}>{item.name}<small>{item.count}</small></button>)}</div>
   {catalog.isPending?<Skeleton count={6}/>:catalog.isError?<ErrorState error={catalog.error} retry={()=>catalog.refetch()}/>:catalog.data.items.length?<div className="book-grid" key={genre}>{catalog.data.items.map((book,index)=><BookCard book={book} key={book._id} index={index}/>)}</div>:<Empty title="Kệ sách này chưa có tác phẩm"/>}
   {genre&&<p className="section-heading-extra" role="status">{catalog.data?.total??'…'} đầu sách trong thể loại {genre}.</p>}
  </section>
  <Reveal className="container"><div className="curation-layout"><div className="curation-copy"><p className="eyebrow">NHỮNG TÁC PHẨM ĐI CÙNG NĂM THÁNG</p><h2>Có những cuốn sách<br/><em>chẳng bao giờ cũ.</em></h2><p>Những trang viết đi qua nhiều thế hệ, vẫn còn điều muốn kể với bạn hôm nay.</p><Link className="text-link" to="/discover?genre=V%C4%83n%20h%E1%BB%8Dc%20kinh%20%C4%91i%E1%BB%83n">Ghé kệ sách kinh điển<ArrowUpRight size={16}/></Link></div><div className="curation-books">{classics.data?.items.map(book=><BookLink key={book._id} book={book}><img src={book.cover} alt={book.title} loading="lazy" width="180" height="270"/></BookLink>)}</div></div></Reveal>
  <section className="container section-new"><SectionTitle label="ĐI THEO TRÍ TÒ MÒ" title="Hôm nay, bạn muốn đi đâu?" to="/genres"/><div className="collection-grid-new">{campaigns.map((item,index)=>{const book=collectionBooks[index].data?.items[0];return <Reveal className="collection-new" key={item.label}><span>{item.label}</span><h3>{item.title}</h3>{book&&<img src={book.cover} alt={`Bìa ${book.title}`} loading="lazy" width="150" height="225"/>}<Link to={`/discover?genre=${encodeURIComponent(item.genre)}`}>{item.link}<MoveUpRight size={15}/></Link></Reveal>;})}</div></section>
  <Reveal className="container"><div className="reading-invite lucian-reading-invite"><div><p className="eyebrow">KHÔNG VỘI. CỨ ĐỌC THÔI.</p><h2>Một chút đọc thử.<br/><em>Một khởi đầu mới.</em></h2><p>Bìa sách khiến bạn tò mò. Những trang đầu sẽ cho bạn biết câu chuyện có dành cho mình. Đọc thử trước, lựa chọn sau.</p><Link className="text-link" to="/discover">Tìm câu chuyện của bạn<ArrowUpRight size={16}/></Link></div><ReadingHighlights/></div></Reveal>
 </>;
}

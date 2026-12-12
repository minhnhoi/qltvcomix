import {createContext,useContext,type RefObject} from 'react';
import type {Reader} from './types';
export type ReadingContextValue={data:Reader;currentPage:number;ready:boolean;turning:RefObject<boolean>;focusPage:(page:number,element?:HTMLElement)=>void;openBook:()=>void};
export const ReadingContext=createContext<ReadingContextValue|null>(null);
export function useReading(){const value=useContext(ReadingContext);if(!value)throw new Error('Book pages require a reading context.');return value;}

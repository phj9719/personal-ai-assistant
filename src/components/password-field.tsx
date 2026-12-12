"use client";

import {useId,useState,type ComponentProps} from "react";
import {Eye,EyeOff} from "lucide-react";

type Props=Pick<ComponentProps<"input">,"name"|"autoComplete"|"required"|"minLength"|"maxLength"> & {label:string};

export function PasswordField({label,...input}:Props) {
  const id=useId();
  const [visible,setVisible]=useState(false);
  const Icon=visible ? EyeOff : Eye;
  return <div className="password-field">
    <label htmlFor={id}>{label}</label>
    <div className="password-field-input">
      <input {...input} id={id} type={visible ? "text" : "password"} autoCapitalize="none" spellCheck={false}/>
      <button type="button" aria-label={label+(visible ? " 숨기기" : " 표시")} aria-controls={id}
        onClick={()=>setVisible(value=>!value)}>
        <Icon size={19} aria-hidden="true"/>
      </button>
    </div>
  </div>;
}
